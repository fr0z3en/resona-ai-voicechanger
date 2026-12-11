import { FFT } from './fft';

/**
 * Log-mel spectrogram in the form the RMVPE pitch model expects:
 * 16 kHz audio, 1024-point STFT with a periodic Hann window, hop 160 (10 ms), centred frames with reflect padding,
 * 128 HTK mel bands from 30 Hz to 8 kHz with Slaney area normalisation, natural log of the magnitude clamped at 1e-5.
 */
export class MelExtractor {
  readonly nMels: number; readonly hop: number; readonly nFft: number;
  private fft: FFT; private window: Float64Array;
  private filters: Float32Array[]; // per band: weights over the nFft/2+1 FFT bins
  private re: Float64Array; private im: Float64Array;

  constructor(readonly sampleRate = 16000, nFft = 1024, hop = 160, nMels = 128, fmin = 30, fmax = 8000) {
    this.nFft = nFft; this.hop = hop; this.nMels = nMels;
    this.fft = new FFT(nFft);
    this.window = new Float64Array(nFft);
    for (let i = 0; i < nFft; i++) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / nFft); // periodic Hann
    this.re = new Float64Array(nFft); this.im = new Float64Array(nFft);
    this.filters = buildMelFilters(sampleRate, nFft, nMels, fmin, fmax);
  }

  frameCount(samples: number): number { return Math.floor(samples / this.hop) + 1; }

  /** Returns a [nMels][frames] matrix flattened band-major (index = band * frames + frame). */
  compute(audio: Float32Array): { data: Float32Array; frames: number } {
    const { nFft, hop, nMels } = this;
    if (audio.length <= nFft / 2) throw new Error('audio is too short for a centred STFT');
    const frames = this.frameCount(audio.length), half = nFft / 2, bins = half + 1;
    const out = new Float32Array(nMels * frames), mag = new Float64Array(bins), last = audio.length - 1;
    const sample = (i: number) => { if (i < 0) i = -i; if (i > last) i = 2 * last - i; return audio[i]; }; // reflect padding
    for (let f = 0; f < frames; f++) {
      const start = f * hop - half;
      for (let i = 0; i < nFft; i++) { this.re[i] = sample(start + i) * this.window[i]; this.im[i] = 0; }
      this.fft.transform(this.re, this.im);
      for (let k = 0; k < bins; k++) mag[k] = Math.hypot(this.re[k], this.im[k]);
      for (let m = 0; m < nMels; m++) {
        const w = this.filters[m]; let acc = 0;
        for (let k = 0; k < bins; k++) acc += w[k] * mag[k];
        out[m * frames + f] = Math.log(Math.max(acc, 1e-5));
      }
    }
    return { data: out, frames };
  }
}

const hzToMel = (f: number) => 2595 * Math.log10(1 + f / 700); // HTK scale
const melToHz = (m: number) => 700 * (Math.pow(10, m / 2595) - 1);

export function buildMelFilters(sr: number, nFft: number, nMels: number, fmin: number, fmax: number): Float32Array[] {
  const bins = nFft / 2 + 1;
  const pts = new Float64Array(nMels + 2);
  const lo = hzToMel(fmin), hi = hzToMel(fmax);
  for (let i = 0; i < pts.length; i++) pts[i] = melToHz(lo + ((hi - lo) * i) / (nMels + 1));
  const filters: Float32Array[] = [];
  for (let m = 0; m < nMels; m++) {
    const w = new Float32Array(bins), enorm = 2 / (pts[m + 2] - pts[m]);
    for (let k = 0; k < bins; k++) {
      const f = (k * sr) / nFft;
      const up = (f - pts[m]) / (pts[m + 1] - pts[m]), down = (pts[m + 2] - f) / (pts[m + 2] - pts[m + 1]);
      w[k] = Math.max(0, Math.min(up, down)) * enorm;
    }
    filters.push(w);
  }
  return filters;
}
