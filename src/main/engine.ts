import * as ort from 'onnxruntime-node';
import { execFile } from 'node:child_process';
import { basename } from 'node:path';
import os from 'node:os';
import { promisify } from 'node:util';
import type { BenchResult, DeviceInfo, EngineConfig, EngineInfo, EngineNotice, EngineSel, EngineStats, Vendor, VoiceInfo, VoiceRequest } from '../shared/ipc';
import { BENCH_N, buildMatMulModel } from './onnxbench';
import { sessionOptions } from './ortutil';
import { Embedder, PitchExtractor } from './rvc/extractors';
import type { ModelStore } from './rvc/modelstore';
import { RvcPipeline } from './rvc/pipeline';
import { VoiceIndex } from './rvc/faiss';
import { defaultParams, RealtimeConverter } from './rvc/realtime';
import { VoiceModel } from './rvc/voice';

const run = promisify(execFile);

function vendorOf(name: string): Vendor {
  if (/nvidia|geforce|rtx|gtx|quadro/i.test(name)) return 'nvidia';
  if (/amd|radeon/i.test(name)) return 'amd';
  if (/intel|arc|iris|uhd/i.test(name)) return 'intel';
  return 'other';
}

export async function listDevices(): Promise<DeviceInfo[]> {
  const out: DeviceInfo[] = [];
  if (process.platform === 'win32') {
    try {
      const { stdout } = await run('powershell', ['-NoProfile', '-Command',
        'Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion | ConvertTo-Json -Compress'], { timeout: 8000 });
      const raw = JSON.parse(stdout) as { Name: string; DriverVersion: string } | { Name: string; DriverVersion: string }[];
      const gpus = (Array.isArray(raw) ? raw : [raw]).filter(g => g.Name && !/basic render|remote|virtual|parsec|meta|indirect/i.test(g.Name));
      gpus.forEach((g, i) => out.push({ id: `dml:${i}`, kind: 'gpu', name: g.Name, vendor: vendorOf(g.Name), adapter: i, driver: g.DriverVersion }));
    } catch { /* GPU list is best-effort; CPU is always offered */ }
  }
  const cpus = os.cpus();
  out.push({ id: 'cpu', kind: 'cpu', name: cpus[0]?.model.trim() ?? 'CPU', vendor: 'cpu', threads: cpus.length });
  return out;
}

export interface EngineEvents {
  onOutput: (pcm48k: Float32Array) => void;
  onNotice?: (n: EngineNotice) => void;
}

/**
 * Owns the compute device, the three ONNX sessions (features, pitch, voice) and the live conversion loop.
 * With no voice loaded, audio passes straight through.
 */
export class Engine {
  private sel: EngineSel = { device: 'cpu', threads: 0 };
  private names = new Map<string, string>();
  private embedder: Embedder | null = null; private pitch: PitchExtractor | null = null;
  private voice: VoiceModel | null = null; private index: VoiceIndex | null = null; private voiceReq: VoiceRequest | null = null; private voiceName = '';
  private converter: RealtimeConverter | null = null;
  private chain: Promise<unknown> = Promise.resolve(); // serialises loads so a device change cannot race a voice load
  cfg: EngineConfig = { pitch: 0, chunkMs: defaultParams.chunkMs, indexRate: 0 };

  constructor(private store: ModelStore, private events: EngineEvents) {}

  async devices() { const d = await listDevices(); d.forEach(x => this.names.set(x.id, x.name)); return d; }

  info(): EngineInfo {
    const voice: VoiceInfo | null = this.voice ? { name: this.voiceName, sampleRate: this.voice.sampleRate, version: this.voice.dim === 256 ? 'v1' : 'v2', hasIndex: !!this.index } : null;
    return { device: this.sel.device, deviceName: this.names.get(this.sel.device) ?? this.sel.device, voice };
  }

  stats(): EngineStats {
    const c = this.converter, s = c?.stats;
    return { active: !!c, chunkMs: c?.params.chunkMs ?? this.cfg.chunkMs, stepMs: s?.stepMs ?? 0, maxMs: s?.maxMs ?? 0, rtf: s?.rtf ?? 0, latencyMs: c ? c.latencyMs : 0, skipped: s?.skipped ?? 0 };
  }

  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const next = this.chain.then(job, job); this.chain = next.catch(() => undefined); return next;
  }

  select(sel: EngineSel): Promise<EngineInfo> {
    return this.exclusive(async () => {
      const changed = sel.device !== this.sel.device || sel.threads !== this.sel.threads;
      this.sel = sel;
      if (changed && this.voiceReq) await this.loadVoiceNow(this.voiceReq, this.voiceName);
      return this.info();
    });
  }

  loadVoice(req: VoiceRequest, name?: string): Promise<VoiceInfo> {
    return this.exclusive(async () => { await this.loadVoiceNow(req, name ?? basename(req.path).replace(/\.onnx$/i, '')); return this.info().voice!; });
  }

  private async loadVoiceNow(req: VoiceRequest, name: string) {
    const early = this.store.missing(['rmvpe']); // every voice needs the pitch network: say so before spending seconds on loading the voice
    if (early.length) throw new Error(`models-missing:${early.map(m => m.id).join(',')}: ${early.map(m => m.title).join(', ')}`);
    await this.teardown();
    const { device, threads } = this.sel;
    try {
      // The voice goes first: its feature width (256 = RVC v1, 768 = v2) decides which feature network it needs.
      // Sessions are created one after another: in parallel they were seen to deadlock DirectML now and then.
      this.voice = await VoiceModel.load(req.path, device, threads);
      const embedderId = this.voice.dim === 256 ? 'embedder-256' : this.voice.dim === 768 ? 'embedder-768' : null;
      if (!embedderId) throw new Error(`voice-unsupported: this voice uses ${this.voice.dim}-dimensional features`);
      const missing = this.store.missing(['rmvpe', embedderId]);
      if (missing.length) throw new Error(`models-missing:${missing.map(m => m.id).join(',')}: ${missing.map(m => m.title).join(', ')}`);
      this.embedder = await Embedder.load(this.store.path(embedderId), device, threads);
      this.pitch = await PitchExtractor.load(this.store.path('rmvpe'), device, threads);
      if (req.index) this.index = VoiceIndex.load(req.index);
      if (this.index && this.index.d !== this.embedder.dim) throw new Error(`index-mismatch: the .index has ${this.index.d}-dimensional vectors but the voice uses ${this.embedder.dim}; it belongs to a different model`);
    } catch (e) { await this.teardown(); throw e; }
    this.voiceReq = req; this.voiceName = name;
    const pipeline = new RvcPipeline(this.embedder!, this.pitch!, this.voice!, this.index);
    // warm up with the real window shape: DirectML compiles kernels on first use and we do not want that to happen mid-sentence
    const p = { ...defaultParams, chunkMs: this.cfg.chunkMs, pitchShift: this.cfg.pitch, indexRate: this.index ? this.cfg.indexRate : 0 };
    await pipeline.convert(new Float32Array((p.extraMs + p.chunkMs + p.lookMs) * 16), { skipMs: p.extraMs - p.synthExtraMs });
    this.converter = new RealtimeConverter(pipeline, pcm => this.events.onOutput(pcm), p,
      (from, to) => { this.cfg.chunkMs = to; this.events.onNotice?.({ kind: 'chunk-raised', from, to }); });
  }

  unloadVoice() { return this.exclusive(async () => { await this.teardown(); this.voiceReq = null; }); }

  private async teardown() {
    this.converter?.close(); this.converter = null;
    const parts = [this.embedder, this.pitch, this.voice, this.index]; this.embedder = null; this.pitch = null; this.voice = null; this.index = null;
    for (const p of parts) await p?.release(); // one at a time, like they were created
  }

  configure(cfg: EngineConfig) {
    this.cfg = cfg;
    if (this.converter) { this.converter.params.pitchShift = cfg.pitch; this.converter.params.indexRate = this.index ? cfg.indexRate : 0; if (this.converter.params.chunkMs !== cfg.chunkMs) { this.converter.params.chunkMs = cfg.chunkMs; this.converter.reset(); } }
  }

  reset() { this.converter?.reset(); }

  /** One 20 ms block from the microphone. Never blocks. */
  push(block: Float32Array) {
    if (this.converter) this.converter.push(block); else this.events.onOutput(block);
  }

  async benchmark(device: string, threads: number): Promise<BenchResult> {
    try {
      // no CPU fallback here: if the GPU can't run it, we want to say so
      const s = await ort.InferenceSession.create(buildMatMulModel(), sessionOptions(device, threads, false));
      const x = new ort.Tensor('float32', new Float32Array(BENCH_N * BENCH_N).fill(0.01), [BENCH_N, BENCH_N]);
      for (let i = 0; i < 3; i++) await s.run({ X: x });
      const runs = 12, t0 = performance.now();
      for (let i = 0; i < runs; i++) await s.run({ X: x });
      const ms = (performance.now() - t0) / runs;
      await s.release();
      return { ms };
    } catch (e) { return { error: (e as Error).message }; }
  }

  /** Release native resources; onnxruntime threads can otherwise keep the process alive on exit. */
  dispose() { return this.exclusive(() => this.teardown()); }
}
