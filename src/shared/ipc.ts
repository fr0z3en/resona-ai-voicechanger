export const SAMPLE_RATE = 48000;
export const BLOCK = 960; // 20 ms at 48 kHz

export interface EngineInfo { device: string; deviceName: string; modelLoaded: string | null }

export type F0Method = 'rmvpe' | 'crepe' | 'harvest';

export interface EngineConfig {
  pitch: number;      // semitones, -24..24
  index: number;      // retrieval index influence, 0..1
  f0: F0Method;
  chunkMs: 40 | 80 | 120 | 200;
}

export type Vendor = 'amd' | 'nvidia' | 'intel' | 'cpu' | 'other';
/** id: 'cpu' or 'dml:<adapter index>' */
export interface DeviceInfo { id: string; kind: 'gpu' | 'cpu'; name: string; vendor: Vendor; adapter?: number; driver?: string; threads?: number }
export interface EngineSel { device: string; threads: number } // threads 0 = auto
export type BenchResult = { ms: number } | { error: string };

export interface PickedModel { name: string; path: string }

export interface Api {
  engineInfo(): Promise<EngineInfo>;
  listDevices(): Promise<DeviceInfo[]>;
  selectDevice(sel: EngineSel): Promise<EngineInfo>;
  benchmark(device: string, threads: number): Promise<BenchResult>;
  pickModel(): Promise<PickedModel | null>;
  loadModel(path: string): Promise<string>;
  configure(cfg: EngineConfig): Promise<void>;
  pathFor(file: File): string;
  process(block: Float32Array): Promise<Float32Array>;
  onToggle(cb: () => void): void;
}
