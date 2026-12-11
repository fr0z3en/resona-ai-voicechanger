import * as ort from 'onnxruntime-node';
import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import type { BenchResult, DeviceInfo, EngineConfig, EngineInfo, EngineSel, Vendor } from '../shared/ipc';
import { BENCH_N, buildMatMulModel } from './onnxbench';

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

function sessionOptions(device: string, threads: number, fallback: boolean): ort.InferenceSession.SessionOptions {
  const eps: ort.InferenceSession.ExecutionProviderConfig[] = [];
  if (device.startsWith('dml:')) eps.push({ name: 'dml', deviceId: Number(device.slice(4)) });
  if (device === 'cpu' || fallback) eps.push('cpu');
  return {
    executionProviders: eps, graphOptimizationLevel: 'all',
    // DirectML requires sequential execution and no memory pattern optimisation
    executionMode: 'sequential', enableMemPattern: false,
    ...(threads > 0 ? { intraOpNumThreads: threads } : {}),
  };
}

export class Engine {
  private session: ort.InferenceSession | null = null;
  private modelPath: string | null = null;
  private modelName: string | null = null;
  private sel: EngineSel = { device: 'cpu', threads: 0 };
  private names = new Map<string, string>();
  cfg: EngineConfig = { pitch: 0, index: 0.5, f0: 'rmvpe', chunkMs: 80 };

  async devices() { const d = await listDevices(); d.forEach(x => this.names.set(x.id, x.name)); return d; }

  info(): EngineInfo {
    return { device: this.sel.device, deviceName: this.names.get(this.sel.device) ?? this.sel.device, modelLoaded: this.modelName };
  }

  async select(sel: EngineSel): Promise<EngineInfo> {
    this.sel = sel;
    if (this.modelPath) await this.load(this.modelPath); // re-create the session on the new device
    return this.info();
  }

  async load(path: string): Promise<string> {
    const next = await ort.InferenceSession.create(path, sessionOptions(this.sel.device, this.sel.threads, true));
    this.session = next; this.modelPath = path;
    this.modelName = path.split(/[\\/]/).pop() ?? path;
    return this.modelName;
  }

  configure(cfg: EngineConfig) { this.cfg = cfg; }

  /** Release native resources; onnxruntime threads can otherwise keep the process alive on exit. */
  async dispose() { const s = this.session; this.session = null; await s?.release(); }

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

  /** TODO(rvc): ContentVec features + pitch extraction -> synthesizer. Currently identity. */
  process(block: Float32Array): Float32Array { return block; }
}
