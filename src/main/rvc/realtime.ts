import { Resampler, resample } from '../dsp/resample';
import { bestOffset, crossfade } from '../dsp/sola';
import type { RvcPipeline } from './pipeline';

export interface RealtimeParams {
  chunkMs: number;       // new audio converted per step (also the step's contribution to latency)
  extraMs: number;       // left context for the feature and pitch networks (cheap; more context = steadier phonetics)
  synthExtraMs: number;  // left context for the voice synthesiser (expensive; its receptive field is short)
  lookMs: number;        // right context; HuBERT's last frames are unreliable without it
  crossfadeMs: number;   // overlap used to join consecutive steps
  searchMs: number;      // SOLA search range, about one pitch period of the lowest voice
  pitchShift: number;    // semitones
  indexRate: number;     // 0..1, needs an index file on the voice
  silenceDb: number;     // below this level a chunk is not converted at all (saves GPU time and removes breath noise)
}
export const defaultParams: RealtimeParams = { chunkMs: 200, extraMs: 500, synthExtraMs: 200, lookMs: 80, crossfadeMs: 24, searchMs: 16, pitchShift: 0, indexRate: 0, silenceDb: -50 };

/** stepMs / rtf / maxMs describe steps that actually ran the network (silent chunks are not converted and not counted). */
export interface RealtimeStats { stepMs: number; maxMs: number; rtf: number; steps: number; skipped: number; silent: number }

const IN = 48000, MODEL_IN = 16000;
/** Block sizes the converter may fall back to when the device cannot keep up. */
export const CHUNK_LADDER = [100, 150, 200, 300, 450, 600, 800, 1200];
const OVERLOAD_STEPS = 4; // consecutive slow steps before backing off

/**
 * Turns a stream of 48 kHz blocks into a stream of converted 48 kHz audio.
 * push() never blocks; steps run one at a time, and if the converter falls behind it skips ahead
 * (a short glitch) rather than letting latency grow.
 */
export class RealtimeConverter {
  stats: RealtimeStats = { stepMs: 0, maxMs: 0, rtf: 0, steps: 0, skipped: 0, silent: 0 };
  private down = new Resampler(IN, MODEL_IN);
  private buf = new Float32Array(MODEL_IN * 10); private len = 0; private origin = 0; // 16 kHz input, absolute index of buf[0] = origin
  private cursor = 0;                // absolute 16 kHz index where the next chunk starts
  private tail: Float32Array | null = null; // held-back crossfade region of the previous step (48 kHz)
  private busy = false; private closed = false; private slow = 0;

  constructor(
    private pipeline: RvcPipeline, private onOutput: (pcm48k: Float32Array) => void,
    public params: RealtimeParams = { ...defaultParams },
    private onOverload?: (from: number, to: number) => void,
  ) {}

  get latencyMs() { return this.params.chunkMs + this.params.lookMs; }

  push(block48k: Float32Array): void {
    if (this.closed) return;
    const x = this.down.process(block48k);
    if (this.len + x.length > this.buf.length) {            // compact, then grow if still needed
      const keepFrom = Math.max(0, this.cursor - this.origin - this.params.extraMs * 16);
      if (keepFrom > 0) { this.buf.copyWithin(0, keepFrom, this.len); this.len -= keepFrom; this.origin += keepFrom; }
      if (this.len + x.length > this.buf.length) { const g = new Float32Array(Math.max(this.buf.length * 2, this.len + x.length)); g.set(this.buf.subarray(0, this.len)); this.buf = g; }
    }
    this.buf.set(x, this.len); this.len += x.length;
    void this.pump();
  }

  reset() { this.tail = null; this.cursor = this.origin + this.len; }
  close() { this.closed = true; }

  private async pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (;;) {
        const p = this.params, chunk = p.chunkMs * 16, look = p.lookMs * 16, end = this.origin + this.len;
        if (this.closed || end < this.cursor + chunk + look) break;
        if (end - (this.cursor + chunk + look) > chunk * 2) { // more than two chunks behind: jump to the newest data
          this.cursor = end - chunk - look; this.tail = null; this.stats.skipped++;
        }
        const out = await this.step();
        this.cursor += chunk;
        if (!this.closed) this.onOutput(out);
      }
    } finally { this.busy = false; }
  }

  /** The device is not keeping up: move to the next larger block so audio keeps flowing instead of stuttering. */
  private backOff() {
    const from = this.params.chunkMs, to = CHUNK_LADDER.find(c => c > from);
    this.slow = 0;
    if (!to) return;
    this.params.chunkMs = to; this.tail = null; this.stats.stepMs = 0; this.stats.rtf = 0; this.stats.steps = 0; this.stats.maxMs = 0;
    this.onOverload?.(from, to);
  }

  private slice(from: number, to: number): Float32Array { // absolute 16 kHz range, zero-filled outside the stored data
    const out = new Float32Array(to - from);
    for (let i = 0, a = from - this.origin; i < out.length; i++) { const j = a + i; if (j >= 0 && j < this.len) out[i] = this.buf[j]; }
    return out;
  }

  private async step(): Promise<Float32Array> {
    const p = this.params, chunk16 = p.chunkMs * 16, extra16 = p.extraMs * 16, look16 = p.lookMs * 16;
    const chunk48 = p.chunkMs * 48, xf = Math.min(p.crossfadeMs * 48, chunk48 >> 1), search = p.searchMs * 48;
    const t = this.cursor;

    const fresh = this.slice(t, t + chunk16);
    let e = 0; for (let i = 0; i < fresh.length; i++) e += fresh[i] * fresh[i];
    if (10 * Math.log10(e / fresh.length + 1e-12) < p.silenceDb) { this.tail = null; this.stats.silent++; return new Float32Array(chunk48); }

    const t0 = performance.now();
    const converted = await this.pipeline.convert(this.slice(t - extra16, t + chunk16 + look16), { pitchShift: p.pitchShift, indexRate: p.indexRate, skipMs: p.extraMs - p.synthExtraMs });
    const ms = performance.now() - t0, s = this.stats;
    s.steps++; s.stepMs = s.steps === 1 ? ms : s.stepMs * 0.8 + ms * 0.2; s.maxMs = Math.max(s.maxMs, ms); s.rtf = s.stepMs / p.chunkMs;
    this.slow = ms > p.chunkMs * 0.95 ? this.slow + 1 : 0;
    if (this.slow >= OVERLOAD_STEPS) this.backOff();
    const out48 = resample(converted, this.pipeline.voice.sampleRate, IN);
    const start = p.synthExtraMs * 48, need = search + xf + chunk48;
    const seg = new Float32Array(need); seg.set(out48.subarray(start, start + need));

    const out = new Float32Array(chunk48);
    if (!this.tail) { out.set(seg.subarray(0, chunk48)); this.tail = seg.slice(chunk48, chunk48 + xf); return out; }
    const o = bestOffset(this.tail, seg, search);
    crossfade(this.tail, seg.subarray(o, o + xf), out);
    out.set(seg.subarray(o + xf, o + chunk48), xf);
    this.tail = seg.slice(o + chunk48, o + chunk48 + xf);
    return out;
  }
}
