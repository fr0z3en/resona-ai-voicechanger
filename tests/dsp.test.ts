import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FFT } from '../src/main/dsp/fft';
import { buildMelFilters, MelExtractor } from '../src/main/dsp/mel';
import { Resampler, resample } from '../src/main/dsp/resample';
import { readWav, writeWav } from '../src/main/dsp/wav';

const sine = (freq: number, sr: number, n: number, amp = 1) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / sr));
const rms = (x: Float32Array, from = 0, to = x.length) => { let s = 0; for (let i = from; i < to; i++) s += x[i] * x[i]; return Math.sqrt(s / (to - from)); };

test('FFT matches a naive DFT', () => {
  const n = 64, re = new Float64Array(n), im = new Float64Array(n), x = Array.from({ length: n }, (_, i) => Math.sin(i * 0.7) + 0.3 * Math.cos(i * 2.1));
  re.set(x); new FFT(n).transform(re, im);
  for (let k = 0; k < n; k++) {
    let er = 0, ei = 0;
    for (let t = 0; t < n; t++) { er += x[t] * Math.cos((2 * Math.PI * k * t) / n); ei -= x[t] * Math.sin((2 * Math.PI * k * t) / n); }
    assert.ok(Math.abs(re[k] - er) < 1e-9 && Math.abs(im[k] - ei) < 1e-9, `bin ${k}`);
  }
});

test('FFT rejects sizes that are not a power of two', () => assert.throws(() => new FFT(100)));

test('resampler keeps a tone intact: 48 kHz → 16 kHz', () => {
  const out = resample(sine(1000, 48000, 48000, 0.8), 48000, 16000);
  assert.equal(out.length, 16000);
  const want = sine(1000, 16000, 16000, 0.8);
  let err = 0; for (let i = 800; i < 15200; i++) err = Math.max(err, Math.abs(out[i] - want[i]));
  assert.ok(err < 0.01, `max error ${err}`);
});

test('resampler removes content above the new Nyquist', () => {
  const out = resample(sine(10000, 48000, 48000), 48000, 16000); // 10 kHz is above 8 kHz
  assert.ok(rms(out, 800, 15200) < 0.003, `residual ${rms(out, 800, 15200)}`);
});

test('resampler handles the 40 kHz → 48 kHz ratio (6/5)', () => {
  const out = resample(sine(500, 40000, 40000, 0.5), 40000, 48000);
  assert.equal(out.length, 48000);
  const want = sine(500, 48000, 48000, 0.5);
  let err = 0; for (let i = 1000; i < 47000; i++) err = Math.max(err, Math.abs(out[i] - want[i]));
  assert.ok(err < 0.01, `max error ${err}`);
});

test('streaming in odd-sized pieces equals one-shot processing', () => {
  const x = Float32Array.from({ length: 9601 }, (_, i) => Math.sin(i * 0.05) + 0.5 * Math.sin(i * 0.31));
  const whole = new Resampler(48000, 16000); const a = whole.process(x);
  const parts = new Resampler(48000, 16000), got: number[] = [];
  for (let i = 0, step = 1; i < x.length; i += step, step = (step * 7 + 3) % 977 + 1) got.push(...parts.process(x.subarray(i, i + step)));
  assert.equal(got.length, a.length);
  for (let i = 0; i < a.length; i++) assert.ok(Math.abs(got[i] - a[i]) < 1e-6, `sample ${i}`);
});

test('mel filterbank: non-negative, ordered and covering 30 Hz – 8 kHz', () => {
  const f = buildMelFilters(16000, 1024, 128, 30, 8000);
  assert.equal(f.length, 128);
  let prevPeak = -1;
  for (const w of f) {
    assert.ok(w.every(v => v >= 0));
    let peak = 0; for (let k = 0; k < w.length; k++) if (w[k] > w[peak]) peak = k;
    assert.ok(peak >= prevPeak); prevPeak = peak;
  }
  assert.ok(f[0].some(v => v > 0) && f[127].some(v => v > 0));
});

test('mel frame count and a pure tone lighting the right band', () => {
  const mel = new MelExtractor(), tone = sine(1000, 16000, 16000, 0.5);
  const { data, frames } = mel.compute(tone);
  assert.equal(frames, 101);
  const mid = 50; let best = 0, bestV = -Infinity;
  for (let m = 0; m < 128; m++) if (data[m * frames + mid] > bestV) { bestV = data[m * frames + mid]; best = m; }
  const hz = (m: number) => 700 * (Math.pow(10, (2595 * Math.log10(1 + 30 / 700) + ((2595 * Math.log10(1 + 8000 / 700) - 2595 * Math.log10(1 + 30 / 700)) * (m + 1)) / 129) / 2595) - 1);
  assert.ok(Math.abs(hz(best) - 1000) < 60, `peak band centre ${hz(best).toFixed(0)} Hz`);
});

test('WAV round trip keeps sample rate and values', () => {
  const x = sine(440, 22050, 2205, 0.6), back = readWav(writeWav({ sampleRate: 22050, samples: x }));
  assert.equal(back.sampleRate, 22050); assert.equal(back.samples.length, x.length);
  for (let i = 0; i < x.length; i++) assert.ok(Math.abs(back.samples[i] - x[i]) < 1 / 16000);
});
