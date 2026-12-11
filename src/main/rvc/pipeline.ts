import { shiftSemitones } from './pitch';
import type { Embedder, PitchExtractor } from './extractors';
import type { VoiceModel } from './voice';

export interface ConvertOptions {
  pitchShift?: number;
  /** Leading audio (ms) that feeds the cheap feature/pitch stages but is not synthesised. The output then starts this much into the window. */
  skipMs?: number;
}
export interface Timings { embedMs: number; pitchMs: number; synthMs: number }

/** Doubles the frame rate of [frames, dim] features (50 → 100 fps) by repeating each frame, like RVC does. */
export function upsample2x(feats: Float32Array, frames: number, dim: number): Float32Array {
  const out = new Float32Array(frames * 2 * dim);
  for (let t = 0; t < frames; t++) {
    const src = feats.subarray(t * dim, (t + 1) * dim);
    out.set(src, 2 * t * dim); out.set(src, (2 * t + 1) * dim);
  }
  return out;
}

/** Whole-window voice conversion: 16 kHz audio in, audio at the voice's sample rate out. */
export class RvcPipeline {
  last: Timings = { embedMs: 0, pitchMs: 0, synthMs: 0 };
  constructor(readonly embedder: Embedder, readonly pitch: PitchExtractor, public voice: VoiceModel) {
    if (embedder.dim !== voice.dim) throw new Error(`feature size mismatch: embedder ${embedder.dim}, voice ${voice.dim}`);
  }

  async convert(audio16k: Float32Array, opts: ConvertOptions = {}): Promise<Float32Array> {
    const t0 = performance.now();
    const [emb, f0] = await Promise.all([this.embedder.embed(audio16k), this.pitch.extract(audio16k)]);
    const t1 = performance.now();
    // frame count RVC uses: limited by the audio length, the (doubled) feature frames and the pitch frames
    const frames = Math.min(Math.floor(audio16k.length / 160), emb.frames * 2, f0.length);
    const feats = upsample2x(emb.data, emb.frames, this.embedder.dim).subarray(0, frames * this.embedder.dim);
    const pitch = shiftSemitones(f0.subarray(0, frames), opts.pitchShift ?? 0);
    const skip = Math.min(Math.max(0, Math.round((opts.skipMs ?? 0) / 10)), Math.max(0, frames - 1));
    const dim = this.embedder.dim;
    const audio = await this.voice.synthesize(feats.subarray(skip * dim), pitch.subarray(skip), frames - skip);
    const t2 = performance.now();
    this.last = { embedMs: t1 - t0, pitchMs: 0, synthMs: t2 - t1 }; // embedder and pitch run concurrently: t1-t0 covers both
    return audio;
  }
}
