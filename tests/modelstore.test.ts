import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelStore, type ModelSpec } from '../src/main/rvc/modelstore';

const payload = Buffer.from('pretend this is a 360 MB neural network '.repeat(500));
const sha = createHash('sha256').update(payload).digest('hex');

async function serve(routes: Record<string, (res: import('node:http').ServerResponse) => void>): Promise<{ base: string; server: Server }> {
  const server = createServer((req, res) => (routes[req.url ?? ''] ?? ((r) => { r.statusCode = 404; r.end(); }))(res));
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
}
const ok = (res: import('node:http').ServerResponse) => { res.setHeader('content-length', payload.length); res.end(payload); };
const spec = (urls: string[], over: Partial<ModelSpec> = {}): ModelSpec => ({ id: 'm', file: 'm.onnx', title: 'Test model', size: payload.length, sha256: sha, urls, ...over });
const dir = () => mkdtempSync(join(tmpdir(), 'resona-store-'));

test('downloads, verifies and atomically installs a model, reporting progress', async () => {
  const { base, server } = await serve({ '/m': ok });
  const d = dir(), store = new ModelStore(d), seen: number[] = [];
  const s = spec([`${base}/m`]);
  await store.download(s, p => seen.push(p.received));
  server.close();
  assert.deepEqual(readFileSync(join(d, 'm.onnx')), payload);
  assert.ok(!existsSync(join(d, 'm.onnx.part')));
  assert.equal(seen.at(-1), payload.length);
});

test('a corrupted download is rejected and leaves nothing behind', async () => {
  const { base, server } = await serve({ '/m': ok });
  const d = dir(), store = new ModelStore(d);
  await assert.rejects(store.download(spec([`${base}/m`], { sha256: '0'.repeat(64) })), /checksum mismatch/);
  server.close();
  assert.ok(!existsSync(join(d, 'm.onnx')) && !existsSync(join(d, 'm.onnx.part')));
});

test('falls back to the next mirror when the first one fails', async () => {
  const { base, server } = await serve({ '/good': ok });
  const d = dir();
  await new ModelStore(d).download(spec([`${base}/missing`, `${base}/good`]));
  server.close();
  assert.ok(existsSync(join(d, 'm.onnx')));
});

test('fails with a clear message when every mirror is down', async () => {
  const { base, server } = await serve({});
  await assert.rejects(new ModelStore(dir()).download(spec([`${base}/a`, `${base}/b`])), /could not download Test model/);
  server.close();
});

test('status() requires the exact size, so a truncated file counts as missing', () => {
  const d = dir(), s = spec([]), store = new ModelStore(d, fetch, [s]);
  assert.equal(store.status()[0].present, false);
  writeFileSync(join(d, 'm.onnx'), payload.subarray(0, 100));
  assert.equal(store.status()[0].present, false);
  writeFileSync(join(d, 'm.onnx'), payload);
  assert.equal(store.status()[0].present, true);
  assert.equal(store.missing().length, 0);
});

test('optional models are not required until a voice asks for them', () => {
  const d = dir(), req = spec([], { id: 'req', file: 'req.onnx' }), opt = spec([], { id: 'opt', file: 'opt.onnx', optional: true });
  const store = new ModelStore(d, fetch, [req, opt]);
  assert.deepEqual(store.missing().map(m => m.id), ['req']);                 // the default list leaves the optional one out
  assert.deepEqual(store.missing(['opt']).map(m => m.id), ['opt']);          // but it can be asked for by name
  assert.deepEqual(store.status().map(s => s.optional), [false, true]);
});
