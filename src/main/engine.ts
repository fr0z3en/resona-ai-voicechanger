import * as ort from 'onnxruntime-node';
import { execFile } from 'node:child_process';
import { basename } from 'node:path';
import os from 'node:os';
import { promisify } from 'node:util';
import type { BenchResult, DeviceInfo, EngineConfig, EngineInfo, EngineNotice, EngineSel, EngineStats, Vendor, VoiceInfo } from '../shared/ipc';
import { BENCH_N, buildMatMulModel } from './onnxbench';
import { sessionOptions } from './ortutil';
import { Embedder, PitchExtractor } from './rvc/extractors';
import type { ModelStore } from './rvc/modelstore';
import { RvcPipeline } from './rvc/pipeline';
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
  private voice: VoiceModel | null = null; private voicePath: string | null = null; private voiceName = '';
  private converter: RealtimeConverter | null = null;
  private chain: Promise<unknown> = Promise.resolve(); // serialises loads so a device change cannot race a voice load
  cfg: EngineConfig = { pitch: 0, chunkMs: defaultParams.chunkMs };

  constructor(private store: ModelStore, private events: EngineEvents) {}

  async devices() { const d = await listDevices(); d.forEach(x => this.names.set(x.id, x.name)); return d; }

  info(): EngineInfo {
    const voice: VoiceInfo | null = this.voice ? { name: this.voiceName, sampleRate: this.voice.sampleRate } : null;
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
      if (changed && this.voicePath) await this.loadVoiceNow(this.voicePath, this.voiceName);
      return this.info();
    });
  }

  loadVoice(path: string): Promise<VoiceInfo> {
    return this.exclusive(async () => { await this.loadVoiceNow(path, basename(path).replace(/\.onnx$/i, '')); return this.info().voice!; });
  }

  private async loadVoiceNow(path: string, name: string) {
    const missing = this.store.missing();
    if (missing.length) throw new Error(`models-missing: ${missing.map(m => m.title).join(', ')}`);
    await this.teardown();
    const { device, threads } = this.sel;
    try {
      [this.embedder, this.pitch, this.voice] = await Promise.all([
        Embedder.load(this.store.path('embedder-768'), device, threads), PitchExtractor.load(this.store.path('rmvpe'), device, threads), VoiceModel.load(path, device, threads)]);
      if (this.voice.dim !== this.embedder.dim) throw new Error(`voice-unsupported: this voice expects ${this.voice.dim}-dimensional features (RVC v1); only v2 voices (768) are supported`);
    } catch (e) { await this.teardown(); throw e; }
    this.voicePath = path; this.voiceName = name;
    const pipeline = new RvcPipeline(this.embedder!, this.pitch!, this.voice!);
    // warm up with the real window shape: DirectML compiles kernels on first use and we do not want that to happen mid-sentence
    const p = { ...defaultParams, chunkMs: this.cfg.chunkMs, pitchShift: this.cfg.pitch };
    await pipeline.convert(new Float32Array((p.extraMs + p.chunkMs + p.lookMs) * 16), { skipMs: p.extraMs - p.synthExtraMs });
    this.converter = new RealtimeConverter(pipeline, pcm => this.events.onOutput(pcm), p,
      (from, to) => { this.cfg.chunkMs = to; this.events.onNotice?.({ kind: 'chunk-raised', from, to }); });
  }

  unloadVoice() { return this.exclusive(async () => { await this.teardown(); this.voicePath = null; }); }

  private async teardown() {
    this.converter?.close(); this.converter = null;
    const parts = [this.embedder, this.pitch, this.voice]; this.embedder = null; this.pitch = null; this.voice = null;
    await Promise.all(parts.map(p => p?.release()));
  }

  configure(cfg: EngineConfig) {
    this.cfg = cfg;
    if (this.converter) { this.converter.params.pitchShift = cfg.pitch; if (this.converter.params.chunkMs !== cfg.chunkMs) { this.converter.params.chunkMs = cfg.chunkMs; this.converter.reset(); } }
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
