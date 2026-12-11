import { crc32 } from 'node:zlib';

/** Writes a PyTorch-style zip checkpoint (pickle protocol 2 + raw storages), so the reader can be tested without PyTorch. */
type Dtype = 'float32' | 'float16';
export interface TestTensor { dims: number[]; values: number[]; dtype?: Dtype; transposed?: boolean }

const u8 = (n: number) => Buffer.from([n]);
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const str = (s: string) => Buffer.concat([Buffer.from([0x58]), u32(Buffer.byteLength(s)), Buffer.from(s)]);        // BINUNICODE
const int = (n: number) => Buffer.concat([Buffer.from([0x4a]), (() => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; })()]); // BININT
const glob = (m: string, n: string) => Buffer.from(`c${m}\n${n}\n`, 'latin1');
const tuple = (items: Buffer[]) => Buffer.concat([Buffer.from([0x28]), ...items, Buffer.from([0x74])]);           // MARK ... TUPLE
const ordered = Buffer.concat([glob('collections', 'OrderedDict'), Buffer.from([0x29, 0x52])]);                  // OrderedDict()

function toHalf(v: number): number {
  const f = new Float32Array([v]), x = new Uint32Array(f.buffer)[0], s = (x >> 16) & 0x8000, e = ((x >> 23) & 255) - 127 + 15, m = (x >> 13) & 1023;
  return e <= 0 ? s : e >= 31 ? s | 0x7c00 : s | (e << 10) | m;
}

export function writeCheckpoint(top: Record<string, unknown>, tensors: Record<string, TestTensor>, prefix = 'model'): Buffer {
  const storages: Buffer[] = [], p: Buffer[] = [Buffer.from([0x80, 2])];
  const value = (v: unknown): Buffer => {
    if (typeof v === 'string') return str(v);
    if (typeof v === 'number') return int(v);
    if (Array.isArray(v)) return Buffer.concat([Buffer.from([0x5d, 0x28]), ...v.map(value), Buffer.from([0x65])]); // EMPTY_LIST MARK items APPENDS
    throw new Error('test writer: unsupported value');
  };
  const tensorPickle = (t: TestTensor): Buffer => {
    const key = String(storages.length), half = t.dtype === 'float16';
    const bytes = Buffer.alloc(t.values.length * (half ? 2 : 4));
    t.values.forEach((x, i) => (half ? bytes.writeUInt16LE(toHalf(x), i * 2) : bytes.writeFloatLE(x, i * 4)));
    storages.push(bytes);
    const cls = glob('torch', half ? 'HalfStorage' : 'FloatStorage');
    const pid = Buffer.concat([tuple([str('storage'), cls, str(key), str('cpu'), int(t.values.length)]), Buffer.from([0x51])]); // BINPERSID
    const size = t.transposed ? [...t.dims].reverse() : t.dims;
    const rowMajor = t.dims.map((_, i) => t.dims.slice(i + 1).reduce((x, y) => x * y, 1)), stride = t.transposed ? [...rowMajor].reverse() : rowMajor;
    return Buffer.concat([glob('torch._utils', '_rebuild_tensor_v2'), tuple([pid, int(0), tuple(size.map(int)), tuple(stride.map(int)), Buffer.from([0x89]), ordered]), Buffer.from([0x52])]);
  };
  const weights = Buffer.concat([ordered, Buffer.from([0x28]), ...Object.entries(tensors).flatMap(([k, t]) => [str(k), tensorPickle(t)]), Buffer.from([0x75])]);
  p.push(Buffer.from([0x7d, 0x28]));                                                         // EMPTY_DICT MARK
  p.push(str('weight'), weights);
  for (const [k, v] of Object.entries(top)) p.push(str(k), value(v));
  p.push(Buffer.from([0x75, 0x2e]));                                                         // SETITEMS STOP
  return zip({ [`${prefix}/data.pkl`]: Buffer.concat(p), ...Object.fromEntries(storages.map((b, i) => [`${prefix}/data/${i}`, b])) });
}

/** The same checkpoint but with a pickle that tries to run a program, as a malicious file would. */
export function writeMalicious(prefix = 'model'): Buffer {
  const pickle = Buffer.concat([Buffer.from([0x80, 2]), glob('os', 'system'), tuple([str('calc')]), Buffer.from([0x52, 0x2e])]);
  return zip({ [`${prefix}/data.pkl`]: pickle });
}

export function zip(files: Record<string, Buffer>): Buffer {
  const out: Buffer[] = [], central: Buffer[] = []; let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name), crc = crc32(data);
    const local = Buffer.concat([u32(0x04034b50), Buffer.from([20, 0, 0, 0, 0, 0, 0, 0, 0, 0]), u32(crc), u32(data.length), u32(data.length), Buffer.from([n.length & 255, n.length >> 8, 0, 0]), n, data]);
    central.push(Buffer.concat([u32(0x02014b50), Buffer.from([20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0]), u32(crc), u32(data.length), u32(data.length), Buffer.from([n.length & 255, n.length >> 8, 0, 0, 0, 0, 0, 0, 0, 0]), u32(0), u32(offset), n]));
    out.push(local); offset += local.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...out, dir, end]);
}
