// Builds a tiny ONNX model (one MatMul) by hand so we can time a device without shipping a model file.
export const varint = (n: number) => { const o: number[] = []; while (n > 127) { o.push((n & 127) | 128); n = Math.floor(n / 128); } o.push(n); return Buffer.from(o); };
export const tag = (f: number, w: number) => varint((f << 3) | w);
export const field = (f: number, p: Buffer) => Buffer.concat([tag(f, 2), varint(p.length), p]);
export const str = (f: number, s: string) => field(f, Buffer.from(s));
export const int = (f: number, n: number) => Buffer.concat([tag(f, 0), varint(n)]);

/** dims: a number is a fixed size, a string is a named dynamic dimension. */
export function valueInfo(name: string, dims: (number | string)[]): Buffer {
  const shape = Buffer.concat(dims.map(d => field(1, typeof d === 'number' ? int(1, d) : str(2, d))));
  const tensorType = Buffer.concat([int(1, 1), field(2, shape)]); // elem_type FLOAT
  return Buffer.concat([str(1, name), field(2, field(1, tensorType))]);
}

export const BENCH_N = 1024;

/** Deterministic pseudo-random weights, so tests can recompute the expected result. */
export function benchWeights(n: number): Float32Array {
  const w = new Float32Array(n * n);
  for (let i = 0; i < w.length; i++) w[i] = ((i * 2654435761) % 1000) / 1e5 - 0.005;
  return w;
}

export function buildMatMulModel(n = BENCH_N): Buffer {
  const w = benchWeights(n);
  const weight = Buffer.concat([...[n, n].map(d => int(1, d)), int(2, 1), str(8, 'W'), field(9, Buffer.from(w.buffer))]);
  const node = Buffer.concat([str(1, 'X'), str(1, 'W'), str(2, 'Y'), str(3, 'mm'), str(4, 'MatMul')]);
  const graph = Buffer.concat([field(1, node), str(2, 'bench'), field(5, weight), field(11, valueInfo('X', [n, n])), field(12, valueInfo('Y', [n, n]))]);
  return Buffer.concat([int(1, 8), str(2, 'resona'), field(7, graph), field(8, Buffer.concat([str(1, ''), int(2, 13)]))]);
}
