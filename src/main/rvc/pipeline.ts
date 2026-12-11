import { shiftSemitones } from './pitch';
import type { Embedder, PitchExtractor } from './extractors';
import type { VoiceModel } from './voice';
import type { VoiceIndex } from './faiss';

export interface ConvertOptions {
  pitchShift?: number;
  /** Leading audio (ms) that feeds the cheap feature/pitch stages but is not synthesised. The output then starts this much into the window. */
  skipMs?: number;
  /** 0..1: how far the features are pulled towards the voice's training data (needs an index). */
  indexRate?: number;
  /** Share of the original features kept on unvoiced frames when an index is used (0.5 = off), protects consonants. */
  protect?: number;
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
  constructor(readonly embedder: Embedder, readonly pitch: PitchExtractor, public voice: VoiceModel, readonly index: VoiceIndex | null = null) {
    if (index && index.d !== embedder.dim) throw new Error(`the index has ${index.d}-dimensional vectors but this voice uses ${embedder.dim}`);
    if (embedder.dim !== voice.dim) throw new Error(`feature size mismatch: embedder ${embedder.dim}, voice ${voice.dim}`);
  }

  async convert(audio16k: Float32Array, opts: ConvertOptions = {}): Promise<Float32Array> {
    const t0 = performance.now();
    const [emb, f0] = await Promise.all([this.embedder.embed(audio16k), this.pitch.extract(audio16k)]);
    const t1 = performance.now();
    // frame count RVC uses: limited by the audio length, the (doubled) feature frames and the pitch frames
    const frames = Math.min(Math.floor(audio16k.length / 160), emb.frames * 2, f0.length);
    const dim = this.embedder.dim;
    const pitch = shiftSemitones(f0.subarray(0, frames), opts.pitchShift ?? 0);
    const skip = Math.min(Math.max(0, Math.round((opts.skipMs ?? 0) / 10)), Math.max(0, frames - 1));
    const original = upsample2x(emb.data, emb.frames, dim).subarray(0, frames * dim);
    let feats = original;
    const rate = opts.indexRate ?? 0;
    if (this.index && rate > 0) {
      // retrieval only for the frames that reach the synthesiser; the context frames are never heard
      const first = Math.min(emb.frames, Math.floor(skip / 2)), n = emb.frames - first;
      const near = await this.index.retrieve(emb.data.subarray(first * dim, emb.frames * dim), n);
      const mixed = emb.data.slice();
      for (let i = 0; i < near.length; i++) mixed[first * dim + i] = near[i] * rate + mixed[first * dim + i] * (1 - rate);
      feats = upsample2x(mixed, emb.frames, dim).subarray(0, frames * dim);
      const protect = opts.protect ?? 0.33;
      if (protect < 0.5) { // keep more of the original sound where there is no pitch (breaths, s/t/k), as RVC does
        feats = feats.slice();
        for (let t = 0; t < frames; t++) { const keep = pitch[t] > 0 ? 1 : protect; for (let j = 0; j < dim; j++) feats[t * dim + j] = feats[t * dim + j] * keep + original[t * dim + j] * (1 - keep); }
      }
    }
    const audio = await this.voice.synthesize(feats.subarray(skip * dim), pitch.subarray(skip), frames - skip);
    const t2 = performance.now();
    this.last = { embedMs: t1 - t0, pitchMs: 0, synthMs: t2 - t1 }; // embedder and pitch run concurrently: t1-t0 covers both
    return audio;
  }
}
