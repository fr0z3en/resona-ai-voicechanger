import * as ort from 'onnxruntime-node';
import { readFileSync } from 'node:fs';
import { createSession } from '../ortutil';
import { field, int, str, valueInfo } from '../onnxbench';

/**
 * Reader and searcher for the faiss `IndexIVFFlat` files RVC produces next to a voice (`added_IVF…_Flat_…index`).
 * RVC uses them to pull each speech feature towards the closest features of the target speaker's training data.
 * Only that one index type is supported, which is what RVC writes.
 */
class Reader {
  constructor(private b: Buffer, public p = 0) {}
  u8() { return this.b[this.p++]; }
  i32() { const v = this.b.readInt32LE(this.p); this.p += 4; return v; }
  u64() { const v = Number(this.b.readBigUInt64LE(this.p)); this.p += 8; return v; }
  f32() { const v = this.b.readFloatLE(this.p); this.p += 4; return v; }
  fourcc() { const s = this.b.toString('latin1', this.p, this.p + 4); this.p += 4; return s; }
  skip(n: number) { this.p += n; }
  floats(n: number): Float32Array { const out = new Float32Array(n); Buffer.from(out.buffer).set(this.b.subarray(this.p, this.p + n * 4)); this.p += n * 4; return out; }
  need(n: number) { if (this.p + n > this.b.length) throw new Error('faiss index is truncated'); }
}

function readHeader(r: Reader): { d: number; ntotal: number } {
  const d = r.i32(), ntotal = r.u64(); r.skip(16);           // two placeholder int64 values
  r.u8();                                                      // is_trained
  const metric = r.i32(); if (metric > 1) r.f32();             // metric_arg
  if (metric !== 1) throw new Error('only L2 faiss indexes are supported');
  return { d, ntotal };
}

export interface RetrieveOptions { k?: number; nprobe?: number }

export class VoiceIndex {
  private centroidSession: ort.InferenceSession | null = null;
  private constructor(
    readonly d: number, readonly ntotal: number, readonly nlist: number, readonly nprobe: number,
    private centroids: Float32Array, private offsets: Int32Array, private sizes: Int32Array, private vectors: Float32Array,
  ) {}

  static load(path: string): VoiceIndex { return VoiceIndex.parse(readFileSync(path)); }

  static parse(buf: Buffer): VoiceIndex {
    const r = new Reader(buf);
    const kind = r.fourcc();
    if (kind !== 'IwFl') throw new Error(`unsupported faiss index type '${kind}': expected an IVF,Flat index as written by RVC`);
    const { d, ntotal } = readHeader(r);
    const nlist = r.u64(), nprobe = r.u64();

    const qKind = r.fourcc();                                  // the coarse quantiser: a flat L2 index holding the centroids
    if (qKind !== 'IxF2') throw new Error(`unsupported quantizer '${qKind}'`);
    const q = readHeader(r), nxb = r.u64();
    if (q.d !== d || nxb !== q.ntotal * d || q.ntotal !== nlist) throw new Error('inconsistent faiss quantizer');
    r.need(nxb * 4); const centroids = r.floats(nxb);

    const mapType = r.u8(); if (mapType > 1) throw new Error('unsupported faiss direct map'); // 0 = none, 1 = array
    r.skip(r.u64() * 8);

    const ils = r.fourcc();
    if (ils !== 'ilar') throw new Error(`unsupported inverted lists '${ils}'`);
    if (r.u64() !== nlist) throw new Error('inconsistent faiss inverted lists');
    if (r.u64() !== d * 4) throw new Error('faiss index is not stored as raw float vectors');
    const sizes = new Int32Array(nlist), listType = r.fourcc();
    if (listType === 'full') { const n = r.u64(); if (n !== nlist) throw new Error('bad list size table'); for (let i = 0; i < n; i++) sizes[i] = r.u64(); }
    else if (listType === 'sprs') { const n = r.u64(), ids = Array.from({ length: n }, () => r.u64()); r.u64(); for (const id of ids) sizes[id] = r.u64(); }
    else throw new Error(`unsupported list layout '${listType}'`);

    const offsets = new Int32Array(nlist); let total = 0;
    for (let i = 0; i < nlist; i++) { offsets[i] = total; total += sizes[i]; }
    const vectors = new Float32Array(total * d);
    for (let i = 0; i < nlist; i++) {
      if (!sizes[i]) continue;
      const bytes = sizes[i] * d * 4; r.need(bytes + sizes[i] * 8);
      Buffer.from(vectors.buffer, offsets[i] * d * 4, bytes).set(buf.subarray(r.p, r.p + bytes));
      r.skip(bytes + sizes[i] * 8);                            // the vectors, then their int64 ids (not needed: we keep the vectors themselves)
    }
    return new VoiceIndex(d, total, nlist, nprobe, centroids, offsets, sizes, vectors);
  }

  /** Squared distance from each query to every centroid, via one Gemm on ONNX Runtime (|q|² is dropped: it does not change the ranking). */
  private async centroidScores(q: Float32Array, nq: number): Promise<Float32Array> {
    if (!this.centroidSession) {
      const { d, nlist, centroids } = this;
      const w = new Float32Array(d * nlist), bias = new Float32Array(nlist);
      for (let c = 0; c < nlist; c++) { let n = 0; for (let j = 0; j < d; j++) { const v = centroids[c * d + j]; w[j * nlist + c] = -2 * v; n += v * v; } bias[c] = n; }
      const tensor = (name: string, dims: number[], f: Float32Array) => Buffer.concat([...dims.map(x => int(1, x)), int(2, 1), str(8, name), field(9, Buffer.from(f.buffer))]);
      const node = Buffer.concat([str(1, 'q'), str(1, 'W'), str(1, 'b'), str(2, 'scores'), str(3, 'gemm'), str(4, 'Gemm')]);
      const graph = Buffer.concat([field(1, node), str(2, 'centroids'), field(5, tensor('W', [d, nlist], w)), field(5, tensor('b', [nlist], bias)),
        field(11, valueInfo('q', ['n', d])), field(12, valueInfo('scores', ['n', nlist]))]);
      const model = Buffer.concat([int(1, 8), str(2, 'resona'), field(7, graph), field(8, Buffer.concat([str(1, ''), int(2, 13)]))]);
      this.centroidSession = await createSession(model, 'cpu', 0, false);
    }
    const out = await this.centroidSession.run({ q: new ort.Tensor('float32', q, [nq, this.d]) });
    return out.scores.data as Float32Array;
  }

  /**
   * RVC's retrieval step: for each query, find the `k` nearest stored vectors and return their average, weighted by
   * the inverse squared distance (the same weighting RVC uses). `queries` is [nq, d] row-major.
   */
  async retrieve(queries: Float32Array, nq: number, opts: RetrieveOptions = {}): Promise<Float32Array> {
    const { d, nlist } = this, k = opts.k ?? 8, nprobe = Math.min(opts.nprobe ?? this.nprobe, nlist);
    const scores = await this.centroidScores(queries, nq), out = new Float32Array(nq * d);
    const bestD = new Float64Array(k), bestAt = new Int32Array(k), probe = new Int32Array(nprobe), probeD = new Float64Array(nprobe);
    for (let i = 0; i < nq; i++) {
      const q = queries.subarray(i * d, (i + 1) * d), row = scores.subarray(i * nlist, (i + 1) * nlist);
      let np = 0;                                              // the nprobe closest centroids, by insertion into a short sorted list
      for (let c = 0; c < nlist; c++) {
        const s = row[c];
        if (np === nprobe && s >= probeD[np - 1]) continue;
        let j = np < nprobe ? np++ : np - 1;
        while (j > 0 && probeD[j - 1] > s) { probeD[j] = probeD[j - 1]; probe[j] = probe[j - 1]; j--; }
        probeD[j] = s; probe[j] = c;
      }
      let found = 0; bestD.fill(Infinity);
      for (let pi = 0; pi < np; pi++) {
        const list = probe[pi], base = this.offsets[list], n = this.sizes[list];
        for (let v = 0; v < n; v++) {
          const off = (base + v) * d; let dist = 0;
          for (let j = 0; j < d; j++) { const t = this.vectors[off + j] - q[j]; dist += t * t; }
          if (found === k && dist >= bestD[k - 1]) continue;
          let at = found < k ? found++ : k - 1;
          while (at > 0 && bestD[at - 1] > dist) { bestD[at] = bestD[at - 1]; bestAt[at] = bestAt[at - 1]; at--; }
          bestD[at] = dist; bestAt[at] = off;
        }
      }
      const dst = out.subarray(i * d, (i + 1) * d);
      if (!found) { dst.set(q); continue; }                    // nothing in the probed lists: leave the feature as it is
      let wsum = 0;
      for (let m = 0; m < found; m++) {
        const w = 1 / Math.max(bestD[m], 1e-12) ** 2, off = bestAt[m]; wsum += w;
        for (let j = 0; j < d; j++) dst[j] += w * this.vectors[off + j];
      }
      for (let j = 0; j < d; j++) dst[j] /= wsum;
    }
    return out;
  }

  release() { const s = this.centroidSession; this.centroidSession = null; return s?.release(); }
}
