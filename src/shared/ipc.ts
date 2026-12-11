export const SAMPLE_RATE = 48000;
export const BLOCK = 960; // 20 ms at 48 kHz

export type Vendor = 'amd' | 'nvidia' | 'intel' | 'cpu' | 'other';
/** id: 'cpu' or 'dml:<adapter index>' */
export interface DeviceInfo { id: string; kind: 'gpu' | 'cpu'; name: string; vendor: Vendor; adapter?: number; driver?: string; threads?: number }
export interface EngineSel { device: string; threads: number } // threads 0 = auto
export type BenchResult = { ms: number } | { error: string };

export interface VoiceRequest { path: string; index?: string; name?: string }
export interface VoiceInfo { name: string; sampleRate: number; version: 'v1' | 'v2'; hasIndex: boolean }
export interface EngineInfo { device: string; deviceName: string; voice: VoiceInfo | null }

export interface EngineConfig {
  pitch: number;      // semitones, -24..24
  chunkMs: number;    // audio converted per step; the main lever between latency and stability
  indexRate: number;  // 0..1, pulls features towards the voice's training data (needs an .index)
}

/** A voice in the library: files live in Resona's own folder, so the originals can be moved or deleted. */
export interface LibraryVoice {
  id: string; name: string;
  file: string; index?: string;        // absolute paths inside the library
  icon?: string;                        // data URL, 128 px
  pitch: number; indexRate: number;     // remembered per voice
  rate?: number; version?: 'v1' | 'v2'; // filled in from the file
  source: string;                       // what it was imported from, for display
}
export interface ImportIssue { file: string; message: string }
export interface ImportResult { added: LibraryVoice[]; issues: ImportIssue[] }
export type VoicePatch = Partial<Pick<LibraryVoice, 'name' | 'icon' | 'pitch' | 'indexRate' | 'rate' | 'version'>>;

export interface ModelStatus { id: string; title: string; size: number; present: boolean; optional: boolean }
export interface ModelProgress { id: string; received: number; total: number }

/** Live numbers from the conversion loop (only steps that ran the network are counted). */
export interface EngineStats { active: boolean; chunkMs: number; stepMs: number; maxMs: number; rtf: number; latencyMs: number; skipped: number }
export type EngineNotice = { kind: 'chunk-raised'; from: number; to: number };

/** Links the renderer may ask the main process to open; it cannot pass arbitrary URLs. */
export type LinkId = 'vbcable' | 'voicemeeter' | 'sound' | 'project';

export interface Api {
  engineInfo(): Promise<EngineInfo>;
  listDevices(): Promise<DeviceInfo[]>;
  selectDevice(sel: EngineSel): Promise<EngineInfo>;
  benchmark(device: string, threads: number): Promise<BenchResult>;
  /** Loads a voice. Rejects with `models-missing:<ids>: <titles>` if base models it needs are not downloaded. */
  loadVoice(req: VoiceRequest): Promise<VoiceInfo>;
  unloadVoice(): Promise<void>;
  configure(cfg: EngineConfig): Promise<void>;
  /** Drop buffered audio and crossfade state (called when the microphone is stopped). */
  reset(): Promise<void>;
  modelsStatus(): Promise<ModelStatus[]>;
  downloadModels(ids?: string[]): Promise<void>;
  cancelDownload(): Promise<void>;

  voicesList(): Promise<LibraryVoice[]>;
  /** Opens a file dialog (.pth .onnx .index .zip, several at once) and imports what was chosen. */
  voicesPick(): Promise<ImportResult | null>;
  voicesImport(paths: string[]): Promise<ImportResult>;
  voicesUpdate(id: string, patch: VoicePatch): Promise<LibraryVoice>;
  voicesRemove(id: string): Promise<void>;
  voicesAttachIndex(id: string): Promise<LibraryVoice | null>;

  openLink(id: LinkId): Promise<void>;
  pathFor(file: File): string;
  /** Fire-and-forget: one 20 ms block of microphone audio at 48 kHz. */
  pushAudio(block: Float32Array): void;
  onAudio(cb: (pcm: Float32Array) => void): void;
  onStats(cb: (s: EngineStats) => void): void;
  onNotice(cb: (n: EngineNotice) => void): void;
  onModelProgress(cb: (p: ModelProgress) => void): void;
  onToggle(cb: () => void): void;
}
