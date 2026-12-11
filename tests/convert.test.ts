import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ort from 'onnxruntime-node';
import { convertPth } from '../src/main/convert/pth';
import { extractWeights, fillTemplate, unpackTemplate } from '../src/main/convert/template';
import { readPth } from '../src/main/convert/torchpth';
import { writeCheckpoint, writeMalicious } from './helpers/torchzip';

const templates = 'assets/templates';
const template = (k: number) => unpackTemplate(readFileSync(join(templates, `rvc-${k}k.bin.gz`)));

test('reads float32 and float16 tensors, plus the training metadata of a voice checkpoint', () => {
  const cp = readPth(writeCheckpoint({ config: [1025, 32, 40000], sr: '40k', version: 'v2', f0: 1 }, {
    'a.weight': { dims: [2, 3], values: [1, 2, 3, 4, 5, 6] },
    'b.bias': { dims: [4], values: [0.5, -1.5, 2, 0.25], dtype: 'float16' },
  }));
  assert.deepEqual(cp.weights.get('a.weight')!.dims, [2, 3]);
  assert.deepEqual([...cp.weights.get('a.weight')!.data], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...cp.weights.get('b.bias')!.data], [0.5, -1.5, 2, 0.25]);   // fp16 is what RVC saves; exactly representable here
  assert.deepEqual(cp.config, [1025, 32, 40000]); assert.equal(cp.sr, '40k'); assert.equal(cp.version, 'v2'); assert.equal(cp.f0, 1);
});

test('a transposed (non-contiguous) tensor is read in its logical order', () => {
  // storage holds [1 2 3 4 5 6] as a 2x3 matrix; the checkpoint stores its transpose (3x2, strides 1 and 3)
  const cp = readPth(writeCheckpoint({}, { 'w': { dims: [2, 3], values: [1, 2, 3, 4, 5, 6], transposed: true } }));
  const t = cp.weights.get('w')!;
  assert.deepEqual(t.dims, [3, 2]);
  assert.deepEqual([...t.data], [1, 4, 2, 5, 3, 6]);
});

test('a malicious pickle is refused instead of being run', () => {
  assert.throws(() => readPth(writeMalicious()), /refusing to load: the checkpoint calls os\.system/);
});

test('files that are not PyTorch checkpoints get a readable error', () => {
  assert.throws(() => readPth(Buffer.from('this is not a model')), /not a PyTorch zip checkpoint/);
});

test('converting rejects checkpoints that are not a pitch-aware RVC voice, with a reason', () => {
  const only = (names: string[], extra = {}) => writeCheckpoint(extra, Object.fromEntries(names.map(n => [n, { dims: [1], values: [0] }])));
  assert.throws(() => convertPth(only(['x']), templates), /does not look like an RVC voice/);
  assert.throws(() => convertPth(only(['enc_p.emb_phone.weight', 'emb_g.weight'], { f0: 0, config: [40000] }), templates), /without pitch/);
  assert.throws(() => convertPth(only(['enc_p.emb_phone.weight', 'emb_g.weight', 'enc_p.emb_pitch.weight'], { config: [32000] }), templates), /32 kHz voices cannot be imported yet/);
});

test('filling a template reports a mismatching checkpoint by name', () => {
  const weights = new Map([['enc_p.emb_phone.weight', { dims: [192, 768], data: new Float32Array(192 * 768) }]]);
  assert.throws(() => fillTemplate(template(40), weights), /missing .*emb_g\.weight|missing /);
});

const ref = '.models/voice-test.onnx';
test('a template filled with its own weights reproduces the exported model byte for byte', { skip: existsSync(ref) ? false : 'reference voice not present' }, () => {
  const original = readFileSync(ref), rebuilt = fillTemplate(template(40), extractWeights(original));
  assert.ok(original.equals(rebuilt));
});

test('the 48 kHz template reproduces a 48 kHz voice, and a v1 voice fits the 40 kHz template', { skip: existsSync('.models/voice-woman_3.onnx') && existsSync('.models/voice-woman_4.onnx') ? false : 'reference voices not present' }, () => {
  const v2 = readFileSync('.models/voice-woman_3.onnx'), v1 = readFileSync('.models/voice-woman_4.onnx');
  assert.ok(v2.equals(fillTemplate(template(48), extractWeights(v2))));
  assert.ok(v1.equals(fillTemplate(template(40), extractWeights(v1))));   // 256-wide features: the template adapts its 'phone' input and embedding
});

const real = '.models/pth/v2-40k.pth';
test('a real PyTorch checkpoint converts to a loadable ONNX voice', { skip: existsSync(real) ? false : 'checkpoint not present', timeout: 120000 }, async () => {
  const { onnx, info } = convertPth(readFileSync(real), templates, { sampleRate: 40000 });
  assert.equal(info.version, 'v2'); assert.equal(info.sampleRate, 40000);
  const s = await ort.InferenceSession.create(onnx, { executionProviders: ['cpu'] });
  assert.deepEqual([...s.inputNames], ['phone', 'phone_lengths', 'pitch', 'pitchf', 'ds', 'rnd']);
  const frames = 20, out = await s.run({
    phone: new ort.Tensor('float32', new Float32Array(frames * 768), [1, frames, 768]), phone_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(frames)]), [1]),
    pitch: new ort.Tensor('int64', new BigInt64Array(frames).fill(100n), [1, frames]), pitchf: new ort.Tensor('float32', new Float32Array(frames).fill(200), [1, frames]),
    ds: new ort.Tensor('int64', BigInt64Array.from([0n]), [1]), rnd: new ort.Tensor('float32', new Float32Array(192 * frames), [1, 192, frames]),
  });
  assert.equal((out.audio.data as Float32Array).length, frames * 400);                  // 10 ms per frame at 40 kHz
  assert.ok((out.audio.data as Float32Array).every(Number.isFinite));
  await s.release();
});
