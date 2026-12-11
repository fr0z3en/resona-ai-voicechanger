import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultParams, RealtimeConverter, type RealtimeParams } from '../src/main/rvc/realtime';
import type { RvcPipeline } from '../src/main/rvc/pipeline';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const sine = (seconds: number, freq = 220, amp = 0.5) => Float32Array.from({ length: Math.round(48000 * seconds) }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / 48000));

/** Stands in for the neural pipeline: returns its input unchanged (at 16 kHz), honouring skipMs like the real one. */
function fakePipeline(delayMs = 0) {
  const calls: number[] = [];
  const pipe = {
    voice: { sampleRate: 16000 },
    async convert(audio: Float32Array, opts: { skipMs?: number } = {}) {
      calls.push(audio.length);
      if (delayMs) await sleep(delayMs);
      return audio.subarray(Math.round(((opts.skipMs ?? 0) * 16000) / 1000));
    },
  };
  return { pipe: pipe as unknown as RvcPipeline, calls };
}

const feed = async (conv: RealtimeConverter, x: Float32Array, paceMs = 0) => {
  for (let i = 0; i + 960 <= x.length; i += 960) { conv.push(x.subarray(i, i + 960)); if (paceMs && i % 9600 === 0) await sleep(paceMs); }
};
const collect = () => { const parts: Float32Array[] = []; return { parts, onOutput: (p: Float32Array) => parts.push(p), join: () => { const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; } }; };

test('a pass-through pipeline reproduces the input through windowing, SOLA and resampling', async () => {
  const { pipe } = fakePipeline(), got = collect(), x = sine(3);
  const conv = new RealtimeConverter(pipe, got.onOutput, { ...defaultParams, chunkMs: 100 });
  await feed(conv, x, 5); await sleep(300); conv.close();
  const y = got.join();
  assert.ok(y.length >= 48000 * 2.5, `only ${y.length} samples came out`);
  let worst = 0; for (let i = 4800; i < y.length - 4800; i++) worst = Math.max(worst, Math.abs(y[i] - x[i]));
  assert.ok(worst < 0.02, `output deviates from the input by ${worst}`);
});

test('every step emits exactly one chunk of samples', async () => {
  const { pipe } = fakePipeline(), got = collect();
  const conv = new RealtimeConverter(pipe, got.onOutput, { ...defaultParams, chunkMs: 150 });
  await feed(conv, sine(2), 5); await sleep(200); conv.close();
  assert.ok(got.parts.length > 5);
  for (const p of got.parts) assert.equal(p.length, 150 * 48);
});

test('silent input is never sent to the network', async () => {
  const { pipe, calls } = fakePipeline(), got = collect();
  const conv = new RealtimeConverter(pipe, got.onOutput, { ...defaultParams, chunkMs: 100 });
  await feed(conv, new Float32Array(48000 * 2), 2); await sleep(100); conv.close();
  assert.equal(calls.length, 0);
  assert.ok(conv.stats.silent > 5);
  assert.ok(got.join().every(v => v === 0));
});

test('a device that cannot keep up makes the converter back off to a larger block', async () => {
  const { pipe } = fakePipeline(160), notices: [number, number][] = [];
  const params: RealtimeParams = { ...defaultParams, chunkMs: 100 };
  const conv = new RealtimeConverter(pipe, () => {}, params, (from, to) => notices.push([from, to]));
  await feed(conv, sine(4), 20); await sleep(400); conv.close();
  assert.ok(notices.length >= 1, 'no back-off happened');
  assert.deepEqual(notices[0], [100, 150]);
  assert.ok(params.chunkMs > 100);
});

test('stats only count steps that ran the network', async () => {
  const { pipe } = fakePipeline(10), got = collect();
  const conv = new RealtimeConverter(pipe, got.onOutput, { ...defaultParams, chunkMs: 100 });
  await feed(conv, sine(1.5), 5); await sleep(200); conv.close();
  assert.ok(conv.stats.steps > 3);
  assert.ok(conv.stats.stepMs >= 9 && conv.stats.stepMs < 60, `stepMs ${conv.stats.stepMs}`);
  assert.ok(conv.stats.maxMs >= conv.stats.stepMs);
});
