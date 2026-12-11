// Objective check of a conversion: does the output follow the input's pitch contour and loudness envelope?
//   node dist-tools/compare.js --a input.wav --b output.wav [--shift 0] [--models .models] [--device cpu]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readWav } from '../src/main/dsp/wav';
import { resample } from '../src/main/dsp/resample';
import { PitchExtractor } from '../src/main/rvc/extractors';

const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };

function envelope(x: Float32Array, hop = 160): Float32Array {
  const n = Math.floor(x.length / hop), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < hop; j++) s += x[i * hop + j] ** 2; out[i] = Math.sqrt(s / hop); }
  return out;
}
function corr(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let ma = 0, mb = 0; const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return sab / Math.sqrt(saa * sbb);
}

/** Ratio of waveform roughness at chunk joins to roughness elsewhere; ~1 means the joins are inaudible. */
function joinRoughness(x: Float32Array, chunk: number): number {
  const rough = (i: number) => Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]);
  let at = 0, nAt = 0, all = 0, nAll = 0;
  for (let i = 2; i < x.length; i++) { const r = rough(i); all += r; nAll++; const m = i % chunk; if (m < 6 || m > chunk - 6) { at += r; nAt++; } }
  return at / nAt / (all / nAll);
}

(async () => {
  const load = (p: string) => { const w = readWav(readFileSync(p)); return resample(w.samples, w.sampleRate, 16000); };
  const joinChunk = Number(arg('chunk48', '0')), raw = readWav(readFileSync(arg('b')!));
  const a = load(arg('a')!), b = load(arg('b')!), shift = Number(arg('shift', '0'));
  const ex = await PitchExtractor.load(join(arg('models', '.models')!, 'rmvpe.onnx'), arg('device', 'cpu')!);
  const [fa, fb] = [await ex.extract(a), await ex.extract(b)];
  const n = Math.min(fa.length, fb.length), both: number[] = [], ra: number[] = [], rb: number[] = [];
  let va = 0, vb = 0;
  for (let i = 0; i < n; i++) {
    if (fa[i] > 0) va++; if (fb[i] > 0) vb++;
    if (fa[i] > 0 && fb[i] > 0) { both.push(i); ra.push(Math.log2(fa[i]) * 12 + shift); rb.push(Math.log2(fb[i]) * 12); }
  }
  const diffs = both.map((_, k) => rb[k] - ra[k]).sort((x, y) => x - y);
  const median = diffs[Math.floor(diffs.length / 2)] ?? NaN;
  const ea = envelope(a), eb = envelope(b);
  console.log(`voiced frames: input ${va}, output ${vb}, in both ${both.length} of ${n}`);
  console.log(`pitch contour correlation (semitones, voiced in both): ${corr(ra, rb).toFixed(4)}`);
  console.log(`median pitch error vs expected shift ${shift}: ${median.toFixed(3)} semitones; 90th percentile |error| ${Math.abs(diffs[Math.floor(diffs.length * 0.95)] - median).toFixed(3)}`);
  if (joinChunk) console.log(`join roughness ratio (chunk = ${joinChunk} samples at ${raw.sampleRate} Hz): ${joinRoughness(raw.samples, joinChunk).toFixed(2)}`);
  console.log(`loudness envelope correlation: ${corr(ea, eb).toFixed(4)}`);
})().catch(e => { console.error(e); process.exit(1); });
