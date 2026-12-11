import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ort from 'onnxruntime-node';
import { benchWeights, buildMatMulModel } from '../src/main/onnxbench';

test('hand-built ONNX model loads and computes a correct MatMul', async () => {
  const n = 8;
  const session = await ort.InferenceSession.create(buildMatMulModel(n), { executionProviders: ['cpu'] });
  assert.deepEqual(session.inputNames, ['X']);
  assert.deepEqual(session.outputNames, ['Y']);

  const x = new Float32Array(n * n).map((_, i) => ((i * 7) % 13) / 13);
  const out = (await session.run({ X: new ort.Tensor('float32', x, [n, n]) })).Y;
  assert.deepEqual(out.dims, [n, n]);

  const w = benchWeights(n), y = out.data as Float32Array;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let want = 0; for (let k = 0; k < n; k++) want += x[r * n + k] * w[k * n + c];
    assert.ok(Math.abs(y[r * n + c] - want) < 1e-4, `Y[${r}][${c}] = ${y[r * n + c]}, expected ${want}`);
  }
  await session.release();
});

test('benchWeights is deterministic and small', () => {
  assert.deepEqual(benchWeights(4), benchWeights(4));
  assert.ok(benchWeights(16).every(v => Math.abs(v) <= 0.005));
});
