import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coarsePitch, decodeSalience, shiftSemitones } from '../src/main/rvc/pitch';
import { upsample2x } from '../src/main/rvc/pipeline';
import { bestOffset, crossfade } from '../src/main/dsp/sola';

const CENTS_OFFSET = 1997.3794084376191;

test('salience decoding recovers the pitch of a clean peak', () => {
  const bins = 360, s = new Float32Array(bins * 3);
  for (let b = 0; b < bins; b++) s[b] = Math.exp(-((b - 180) ** 2) / 4);          // frame 0: strong peak at bin 180
  for (let b = 0; b < bins; b++) s[2 * bins + b] = 0.01 * Math.exp(-((b - 100) ** 2) / 4); // frame 2: weak → unvoiced
  const f0 = decodeSalience(s, 3);
  const want = 10 * Math.pow(2, (20 * 180 + CENTS_OFFSET) / 1200);
  assert.ok(Math.abs(f0[0] - want) < 0.5, `${f0[0]} vs ${want}`);
  assert.equal(f0[1], 0); assert.equal(f0[2], 0);
});

test('semitone shift doubles the frequency per octave and keeps unvoiced frames at zero', () => {
  const out = shiftSemitones(Float32Array.from([0, 100, 220]), 12);
  assert.deepEqual([...out], [0, 200, 440]);
  const same = Float32Array.from([1, 2]); assert.equal(shiftSemitones(same, 0), same);
});

test('coarse pitch quantisation matches the RVC mel mapping', () => {
  const mel = (f: number) => 1127 * Math.log(1 + f / 700), lo = mel(50), hi = mel(1100);
  const want = (f: number) => Math.round(((mel(f) - lo) * 254) / (hi - lo) + 1);
  const c = coarsePitch(Float32Array.from([0, 50, 110, 220, 440, 1100, 5000]));
  assert.equal(c[0], 1n); assert.equal(c[1], 1n);                       // unvoiced and the lowest pitch
  for (const [i, f] of [[2, 110], [3, 220], [4, 440]] as const) assert.equal(c[i], BigInt(want(f)));
  assert.equal(c[5], 255n); assert.equal(c[6], 255n);                    // clamped at the top
  for (let i = 2; i < 6; i++) assert.ok(c[i] > c[i - 1]);                // monotonic
});

test('feature frames are doubled from 50 to 100 per second', () => {
  const out = upsample2x(Float32Array.from([1, 2, 3, 4, 5, 6]), 3, 2);
  assert.deepEqual([...out], [1, 2, 1, 2, 3, 4, 3, 4, 5, 6, 5, 6]);
});

test('SOLA finds the offset that lines a segment up with the held-back tail', () => {
  const wave = (n: number) => Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * i) / 100) + 0.4 * Math.sin((2 * Math.PI * i) / 37));
  const seg = wave(1200), tail = seg.slice(37, 37 + 300);
  assert.equal(bestOffset(tail, seg, 100), 37);
});

test('crossfade is amplitude-preserving for identical signals', () => {
  const x = new Float32Array(200).fill(0.5), out = new Float32Array(200);
  crossfade(x, x, out);
  for (const v of out) assert.ok(Math.abs(v - 0.5) < 1e-6);
  const a = new Float32Array(50).fill(1), b = new Float32Array(50).fill(-1), o = new Float32Array(50);
  crossfade(a, b, o); assert.ok(o[0] > 0.9 && o[49] < -0.9);
});
