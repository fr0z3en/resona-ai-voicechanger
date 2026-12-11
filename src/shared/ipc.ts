export const SAMPLE_RATE = 48000;
export const BLOCK = 960; // 20 ms at 48 kHz

export type Vendor = 'amd' | 'nvidia' | 'intel' | 'cpu' | 'other';
/** id: 'cpu' or 'dml:<adapter index>' */
export interface DeviceInfo { id: string; kind: 'gpu' | 'cpu'; name: string; vendor: Vendor; adapter?: number; driver?: string; threads?: number }
export interface EngineSel { device: string; threads: number } // threads 0 = auto
export type BenchResult = { ms: number } | { error: string };

export interface VoiceInfo { name: string; sampleRate: number }
export interface EngineInfo { device: string; deviceName: string; voice: VoiceInfo | null }

export interface EngineConfig {
  pitch: number;     // semitones, -24..24
  chunkMs: number;   // audio converted per step; the main lever between latency and stability
}

export interface PickedModel { name: string; path: string }
export interface ModelStatus { id: string; title: string; size: number; present: boolean }
export interface ModelProgress { id: string; received: number; total: number }

/** Live numbers from the conversion loop (only steps that ran the network are counted). */
export interface EngineStats { active: boolean; chunkMs: number; stepMs: number; maxMs: number; rtf: number; latencyMs: number; skipped: number }
export type EngineNotice = { kind: 'chunk-raised'; from: number; to: number };

export interface Api {
  engineInfo(): Promise<EngineInfo>;
  listDevices(): Promise<DeviceInfo[]>;
  selectDevice(sel: EngineSel): Promise<EngineInfo>;
  benchmark(device: string, threads: number): Promise<BenchResult>;
  pickModel(): Promise<PickedModel | null>;
  /** Loads an RVC voice (.onnx). Rejects with a message starting with `models-missing` if the base models are not downloaded. */
  loadVoice(path: string): Promise<VoiceInfo>;
  unloadVoice(): Promise<void>;
  configure(cfg: EngineConfig): Promise<void>;
  /** Drop buffered audio and crossfade state (called when the microphone is stopped). */
  reset(): Promise<void>;
  modelsStatus(): Promise<ModelStatus[]>;
  downloadModels(): Promise<void>;
  cancelDownload(): Promise<void>;
  pathFor(file: File): string;
  /** Fire-and-forget: one 20 ms block of microphone audio at 48 kHz. */
  pushAudio(block: Float32Array): void;
  onAudio(cb: (pcm: Float32Array) => void): void;
  onStats(cb: (s: EngineStats) => void): void;
  onNotice(cb: (n: EngineNotice) => void): void;
  onModelProgress(cb: (p: ModelProgress) => void): void;
  onToggle(cb: () => void): void;
}
