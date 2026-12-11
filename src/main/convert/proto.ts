/** Minimal protobuf wire-format walker, enough to take an ONNX model apart and put it back together. */
export interface Field {
  f: number; w: number;
  start: number; end: number;      // byte range of the whole field, tag included
  v?: bigint;                      // varint value (wire type 0)
  s?: number; e?: number;          // payload range (wire types 1, 2, 5)
}

export function* fields(buf: Buffer, start = 0, end = buf.length): Generator<Field> {
  let p = start;
  const varint = (): bigint => { let r = 0n, s = 0n; for (;;) { const b = buf[p++]; r |= BigInt(b & 127) << s; if (!(b & 128)) return r; s += 7n; } };
  while (p < end) {
    const begin = p, key = Number(varint()), f = key >> 3, w = key & 7;
    if (w === 0) { const v = varint(); yield { f, w, start: begin, end: p, v }; }
    else if (w === 2) { const n = Number(varint()); yield { f, w, start: begin, end: p + n, s: p, e: p + n }; p += n; }
    else if (w === 1) { yield { f, w, start: begin, end: p + 8, s: p, e: p + 8 }; p += 8; }
    else if (w === 5) { yield { f, w, start: begin, end: p + 4, s: p, e: p + 4 }; p += 4; }
    else throw new Error(`unsupported protobuf wire type ${w}`);
  }
  if (p !== end) throw new Error('protobuf is truncated');
}

export const text = (buf: Buffer, x: Field) => buf.toString('utf8', x.s, x.e);
