import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RvcPipeline } from '../src/main/rvc/pipeline';
import type { Embedder, PitchExtractor } from '../src/main/rvc/extractors';
import type { VoiceIndex } from '../src/main/rvc/faiss';
import type { VoiceModel } from '../src/main/rvc/voice';

const dim = 4, EMB_FRAMES = 6, SAMPLES = 1920;           // 120 ms: 6 feature frames, 12 pitch frames

/** Stand-ins that make the numbers obvious: features are 1, the index returns 3, frames 0-5 of the pitch are unvoiced. */
function rig(opts: { retrieved?: number } = {}) {
  const seen = { phone: new Float32Array(0), f0: new Float32Array(0), frames: 0, queries: 0 };
  const embedder = { dim, async embed() { return { data: new Float32Array(EMB_FRAMES * dim).fill(1), frames: EMB_FRAMES }; } } as unknown as Embedder;
  const pitch = { async extract() { return Float32Array.from({ length: 13 }, (_, i) => (i < 6 ? 0 : 200)); } } as unknown as PitchExtractor;
  const voice = { dim, sampleRate: 40000, async synthesize(phone: Float32Array, f0: Float32Array, frames: number) { Object.assign(seen, { phone: phone.slice(), f0: f0.slice(), frames }); return new Float32Array(frames * 400); } } as unknown as VoiceModel;
  const index = { d: dim, async retrieve(_q: Float32Array, n: number) { seen.queries = n; return new Float32Array(n * dim).fill(opts.retrieved ?? 3); } } as unknown as VoiceIndex;
  return { seen, make: (withIndex: boolean) => new RvcPipeline(embedder, pitch, voice, withIndex ? index : null) };
}
const audio = new Float32Array(SAMPLES);

test('without an index the features go to the synthesiser untouched', async () => {
  const { seen, make } = rig();
  await make(false).convert(audio, { indexRate: 1 });      // a rate without an index must do nothing
  assert.equal(seen.frames, 12); assert.ok(seen.phone.every(v => v === 1));
});

test('the index rate blends retrieved and original features', async () => {
  for (const [rate, want] of [[0, 1], [0.5, 2], [1, 3]] as const) {
    const { seen, make } = rig();
    await make(true).convert(audio, { indexRate: rate, protect: 0.5 });
    assert.ok(seen.phone.every(v => Math.abs(v - want) < 1e-6), `rate ${rate}: expected ${want}`);
  }
});

test('protect keeps more of the original sound on frames without pitch', async () => {
  const { seen, make } = rig();
  await make(true).convert(audio, { indexRate: 1, protect: 0.2 });
  for (let t = 0; t < 12; t++) {
    const want = t < 6 ? 3 * 0.2 + 1 * 0.8 : 3;             // unvoiced frames: 20 % retrieved, 80 % original
    assert.ok(Math.abs(seen.phone[t * dim] - want) < 1e-6, `frame ${t}: ${seen.phone[t * dim]} vs ${want}`);
  }
});

test('retrieval and synthesis only cover the frames that are heard (skipMs)', async () => {
  const { seen, make } = rig();
  await make(true).convert(audio, { indexRate: 1, protect: 0.5, skipMs: 40 });
  assert.equal(seen.frames, 12 - 4);                         // 40 ms = 4 pitch frames are context only
  assert.equal(seen.queries, EMB_FRAMES - 2);                // and 2 feature frames are not even looked up
  assert.equal(seen.f0.length, 8);
});

test('the pitch shift moves every voiced frame and leaves unvoiced ones at zero', async () => {
  const { seen, make } = rig();
  await make(false).convert(audio, { pitchShift: 12 });
  assert.deepEqual([...seen.f0.slice(0, 6)], [0, 0, 0, 0, 0, 0]);
  assert.ok(seen.f0.slice(6).every(v => v === 400));
});

test('an index of the wrong width is rejected when the pipeline is built', () => {
  const { make } = rig();
  const wrong = { d: dim + 1 } as unknown as VoiceIndex;
  const p = make(false);
  assert.throws(() => new RvcPipeline(p.embedder, p.pitch, p.voice, wrong), /5-dimensional vectors but this voice uses 4/);
});
