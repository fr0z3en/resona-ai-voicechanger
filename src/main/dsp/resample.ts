const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

function besselI0(x: number): number {
  let sum = 1, term = 1;
  for (let k = 1; k < 40; k++) { term *= (x / (2 * k)) * (x / (2 * k)); sum += term; if (term < 1e-12 * sum) break; }
  return sum;
}

/**
 * Streaming rational resampler: windowed-sinc (Kaiser) polyphase interpolation.
 * Feed any number of samples to process(); the output is continuous across calls.
 */
const tableCache = new Map<string, Float32Array[]>();

export class Resampler {
  private up: number; private down: number; private half: number;
  private table: Float32Array[]; // table[phase][tap]
  private buf = new Float32Array(0);
  private nOut = 0;      // output samples produced so far
  private consumed = 0;  // input samples dropped from the front of buf

  constructor(inRate: number, outRate: number, zeroCrossings = 14) {
    const g = gcd(inRate, outRate);
    this.up = outRate / g; this.down = inRate / g;
    const scale = Math.min(1, this.up / this.down); // lower the cutoff when decimating
    this.half = Math.ceil(zeroCrossings / scale);
    const beta = 9, norm = besselI0(beta), width = zeroCrossings / scale;
    const key = `${this.up}/${this.down}/${zeroCrossings}`, cached = tableCache.get(key);
    this.table = cached ?? [];
    if (!cached) for (let p = 0; p < this.up; p++) {
      const frac = p / this.up, taps = new Float32Array(2 * this.half);
      for (let j = 0; j < taps.length; j++) {
        const x = frac - (j - this.half + 1); // distance from the sample j to the output instant
        const r = x / width;
        const win = Math.abs(r) < 1 ? besselI0(beta * Math.sqrt(1 - r * r)) / norm : 0;
        const a = Math.PI * scale * x;
        taps[j] = (Math.abs(a) < 1e-9 ? 1 : Math.sin(a) / a) * scale * win;
      }
      this.table.push(taps);
    }
    if (!cached) tableCache.set(key, this.table);
    this.buf = new Float32Array(this.half); // leading zeros so the first outputs see silence before t=0
    this.consumed = -this.half;
  }

  process(input: Float32Array): Float32Array {
    const merged = new Float32Array(this.buf.length + input.length);
    merged.set(this.buf); merged.set(input, this.buf.length);
    this.buf = merged;
    const out: number[] = [];
    for (;;) {
      const pos = this.nOut * this.down, base = Math.floor(pos / this.up), phase = pos % this.up;
      const first = base - this.half + 1 - this.consumed;           // index in buf of the first tap
      if (first + 2 * this.half > this.buf.length) break;           // not enough input yet
      const taps = this.table[phase];
      let acc = 0;
      for (let j = 0; j < taps.length; j++) acc += this.buf[first + j] * taps[j];
      out.push(acc); this.nOut++;
    }
    // drop input that no later output can reference
    const nextBase = Math.floor((this.nOut * this.down) / this.up) - this.half + 1 - this.consumed;
    if (nextBase > 0) { this.buf = this.buf.slice(nextBase); this.consumed += nextBase; }
    return Float32Array.from(out);
  }

  /** Feed `half` zeros so the tail of the signal is flushed. */
  flush(): Float32Array { return this.process(new Float32Array(this.half + 1)); }
}

/** One-shot helper. Output length is round(n * outRate / inRate). */
export function resample(x: Float32Array, inRate: number, outRate: number): Float32Array {
  if (inRate === outRate) return x.slice();
  const r = new Resampler(inRate, outRate);
  const a = r.process(x), b = r.flush();
  const want = Math.round((x.length * outRate) / inRate), out = new Float32Array(want);
  out.set(a.subarray(0, Math.min(a.length, want)));
  if (a.length < want) out.set(b.subarray(0, want - a.length), a.length);
  return out;
}
