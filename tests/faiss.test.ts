import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { VoiceIndex } from '../src/main/rvc/faiss';

// --- a writer for the same IVF,Flat layout, so the reader can be tested without faiss ---
const u8 = (n: number) => Buffer.from([n]);
const i32 = (n: number) => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const f32s = (a: number[]) => Buffer.from(Float32Array.from(a).buffer);
const header = (d: number, n: number) => Buffer.concat([i32(d), u64(n), u64(1 << 20), u64(1 << 20), u8(1), i32(1)]);

function writeIvfFlat(d: number, centroids: number[][], lists: number[][][], nprobe: number, sparse = false): Buffer {
  const ntotal = lists.reduce((n, l) => n + l.length, 0), parts: Buffer[] = [];
  parts.push(Buffer.from('IwFl'), header(d, ntotal), u64(centroids.length), u64(nprobe));
  parts.push(Buffer.from('IxF2'), header(d, centroids.length), u64(centroids.length * d), f32s(centroids.flat()));
  parts.push(u8(0), u64(0));                                   // direct map: none, empty array
  parts.push(Buffer.from('ilar'), u64(centroids.length), u64(d * 4));
  const sizes = lists.map(l => l.length);
  if (!sparse) parts.push(Buffer.from('full'), u64(sizes.length), ...sizes.map(u64));
  else { const ids = sizes.map((s, i) => (s ? i : -1)).filter(i => i >= 0); parts.push(Buffer.from('sprs'), u64(ids.length), ...ids.map(u64), u64(ids.length), ...ids.map(i => u64(sizes[i]))); }
  let id = 0;
  for (const l of lists) if (l.length) { parts.push(f32s(l.flat()), ...l.map(() => u64(id++))); }
  return Buffer.concat(parts);
}

const rnd = (() => { let s = 12345; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1; })();
const vec = (d: number, around?: number[]) => Array.from({ length: d }, (_, j) => (around ? around[j] : 0) + rnd() * (around ? 0.3 : 3));

function makeIndex(d = 8, nlist = 6, per = 25, sparse = false) {
  const centroids = Array.from({ length: nlist }, () => vec(d));
  const lists = centroids.map(c => Array.from({ length: per }, () => vec(d, c)));
  lists[2] = [];                                               // an empty list exercises the sparse layout
  return { centroids, lists, buf: writeIvfFlat(d, centroids, lists, nlist, sparse) };
}

test('reads an IVF,Flat index written in the faiss layout (full and sparse list tables)', () => {
  for (const sparse of [false, true]) {
    const { buf } = makeIndex(8, 6, 25, sparse), idx = VoiceIndex.parse(buf);
    assert.equal(idx.d, 8); assert.equal(idx.nlist, 6); assert.equal(idx.ntotal, 125); assert.equal(idx.nprobe, 6);
  }
});

test('rejects files that are not an RVC IVF,Flat index', () => {
  assert.throws(() => VoiceIndex.parse(Buffer.from('IxF2' + '\0'.repeat(64))), /unsupported faiss index type/);
  assert.throws(() => VoiceIndex.parse(makeIndex().buf.subarray(0, 200)), /truncated|RangeError|out of range/i);
});

test('retrieval equals an exhaustive nearest-neighbour search when every list is probed', async () => {
  const d = 8, { buf, lists } = makeIndex(d), idx = VoiceIndex.parse(buf), all = lists.flat();
  const q = vec(d), got = await idx.retrieve(Float32Array.from(q), 1, { k: 4 });
  const near = all.map(v => ({ v, dist: v.reduce((s, x, j) => s + (x - q[j]) ** 2, 0) })).sort((a, b) => a.dist - b.dist).slice(0, 4);
  const ws = near.map(n => 1 / n.dist ** 2), wsum = ws.reduce((a, b) => a + b, 0);
  for (let j = 0; j < d; j++) {
    const want = near.reduce((s, n, m) => s + ws[m] * n.v[j], 0) / wsum;
    assert.ok(Math.abs(got[j] - want) < 1e-3, `dim ${j}: ${got[j]} vs ${want}`);
  }
  await idx.release();
});

test('a stored vector retrieves itself', async () => {
  const d = 8, { buf, lists } = makeIndex(d), idx = VoiceIndex.parse(buf), target = lists[4][7];
  const got = await idx.retrieve(Float32Array.from(target), 1, { k: 8 });
  for (let j = 0; j < d; j++) assert.ok(Math.abs(got[j] - target[j]) < 1e-3);
  await idx.release();
});

const real = join(process.env.RESONA_MODELS ?? '.models', 'kurage.index');
test('real RVC index: parses, and every query finds its own vector', { skip: existsSync(real) ? false : 'index file not present', timeout: 120000 }, async () => {
  const t0 = performance.now(), idx = VoiceIndex.load(real), loadMs = performance.now() - t0;
  assert.equal(idx.d, 256); assert.ok(idx.ntotal > 100000 && idx.nlist > 1000);
  // take 30 stored-like queries: centroids are inside the data's range, so retrieval must stay close to them
  const nq = 30, q = new Float32Array(nq * idx.d);
  for (let i = 0; i < nq; i++) q.set((idx as unknown as { centroids: Float32Array }).centroids.subarray(i * 50 * idx.d, (i * 50 + 1) * idx.d), i * idx.d);
  await idx.retrieve(q, nq);                                   // warm-up (builds the centroid session)
  const t1 = performance.now(), out = await idx.retrieve(q, nq), ms = performance.now() - t1;
  console.log(`      real index: ${idx.ntotal} vectors, ${idx.nlist} lists, nprobe ${idx.nprobe}; load ${loadMs.toFixed(0)} ms; ${nq} queries in ${ms.toFixed(1)} ms`);
  assert.ok(out.every(Number.isFinite));
  let nearest = 0; for (let i = 0; i < nq; i++) { let dist = 0; for (let j = 0; j < idx.d; j++) dist += (out[i * idx.d + j] - q[i * idx.d + j]) ** 2; nearest += Math.sqrt(dist); }
  assert.ok(nearest / nq < 5, `average distance to the query ${nearest / nq}`);
  assert.ok(ms < 400, `${nq} queries took ${ms} ms`);
  await idx.release();
});
