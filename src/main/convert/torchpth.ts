import { inflateRawSync } from 'node:zlib';

/**
 * Reads PyTorch `.pth` checkpoints without PyTorch and without executing anything.
 * A `.pth` is a zip of a pickle plus raw tensor storages; pickles can run arbitrary code when loaded by Python,
 * so this is a small interpreter that understands only the handful of constructs a model checkpoint uses
 * and rejects every other global with an error.
 */
export interface Tensor { dims: number[]; data: Float32Array }
export interface Checkpoint {
  weights: Map<string, Tensor>;
  config?: unknown[]; version?: string; sr?: string | number; f0?: number;
}

// ---------- zip ----------
export function readZip(buf: Buffer): Map<string, () => Buffer> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a PyTorch zip checkpoint (re-save the model with a recent PyTorch)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map<string, () => Buffer>();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('corrupt zip directory');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.set(name, () => {
      const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const raw = buf.subarray(dataAt, dataAt + csize);
      if (method === 0) return raw;
      if (method === 8) return inflateRawSync(raw);
      throw new Error(`unsupported zip compression ${method}`);
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// ---------- pickle ----------
const MARK = Symbol('mark');
type Value = unknown;
interface Global { module: string; name: string }
interface StorageRef { type: string; key: string }
interface TensorRef { storage: StorageRef; offset: number; size: number[]; stride: number[] }

const STORAGE_DTYPES: Record<string, number> = { FloatStorage: 4, HalfStorage: 2, BFloat16Storage: 2, DoubleStorage: 8 };

function half(h: number): number {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  if (e === 0) return s * 2 ** -14 * (m / 1024);
  if (e === 31) return m ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + m / 1024);
}

function unpickle(data: Buffer): Value {
  const stack: Value[] = [], memo = new Map<number, Value>();
  let p = 0;
  const popMark = (): Value[] => { const i = stack.lastIndexOf(MARK); if (i < 0) throw new Error('bad pickle: no mark'); const items = stack.splice(i + 1); stack.pop(); return items; };
  const line = () => { const e = data.indexOf(10, p); const s = data.toString('latin1', p, e); p = e + 1; return s; };
  for (;;) {
    const op = data[p++];
    switch (op) {
      case 0x80: p += 1; break;                                           // PROTO
      case 0x95: p += 8; break;                                           // FRAME
      case 0x2e: return stack.pop();                                      // STOP
      case 0x28: stack.push(MARK); break;
      case 0x7d: stack.push(new Map()); break;                            // EMPTY_DICT
      case 0x5d: stack.push([]); break;                                   // EMPTY_LIST
      case 0x29: stack.push([]); break;                                   // EMPTY_TUPLE
      case 0x4e: stack.push(null); break;
      case 0x88: stack.push(true); break; case 0x89: stack.push(false); break;
      case 0x4b: stack.push(data[p]); p += 1; break;                      // BININT1
      case 0x4d: stack.push(data.readUInt16LE(p)); p += 2; break;         // BININT2
      case 0x4a: stack.push(data.readInt32LE(p)); p += 4; break;          // BININT
      case 0x8a: { const n = data[p++]; stack.push(n ? Number(data.readIntLE(p, Math.min(n, 6))) : 0); p += n; break; } // LONG1
      case 0x47: stack.push(data.readDoubleBE(p)); p += 8; break;         // BINFLOAT
      case 0x58: { const n = data.readUInt32LE(p); p += 4; stack.push(data.toString('utf8', p, p + n)); p += n; break; } // BINUNICODE
      case 0x8c: { const n = data[p++]; stack.push(data.toString('utf8', p, p + n)); p += n; break; }                      // SHORT_BINUNICODE
      case 0x55: { const n = data[p++]; stack.push(data.toString('latin1', p, p + n)); p += n; break; }                    // SHORT_BINSTRING
      case 0x54: { const n = data.readUInt32LE(p); p += 4; stack.push(data.toString('latin1', p, p + n)); p += n; break; } // BINSTRING
      case 0x43: { const n = data[p++]; stack.push(data.subarray(p, p + n)); p += n; break; }                              // SHORT_BINBYTES
      case 0x42: { const n = data.readUInt32LE(p); p += 4; stack.push(data.subarray(p, p + n)); p += n; break; }           // BINBYTES
      case 0x49: stack.push(Number(line())); break; case 0x4c: stack.push(Number(line().replace(/L$/, ''))); break;
      case 0x71: memo.set(data[p++], stack[stack.length - 1]); break;                                                      // BINPUT
      case 0x72: memo.set(data.readUInt32LE(p), stack[stack.length - 1]); p += 4; break;                                   // LONG_BINPUT
      case 0x94: memo.set(memo.size, stack[stack.length - 1]); break;                                                      // MEMOIZE
      case 0x68: stack.push(memo.get(data[p++])); break;                                                                   // BINGET
      case 0x6a: stack.push(memo.get(data.readUInt32LE(p))); p += 4; break;                                                // LONG_BINGET
      case 0x63: { const module = line(), name = line(); stack.push({ module, name } as Global); break; }                  // GLOBAL
      case 0x93: { const name = stack.pop() as string, module = stack.pop() as string; stack.push({ module, name } as Global); break; } // STACK_GLOBAL
      case 0x85: stack.push([stack.pop()]); break;
      case 0x86: { const b = stack.pop(), a = stack.pop(); stack.push([a, b]); break; }
      case 0x87: { const c = stack.pop(), b = stack.pop(), a = stack.pop(); stack.push([a, b, c]); break; }
      case 0x74: stack.push(popMark()); break;                                                                             // TUPLE
      case 0x6c: stack.push(popMark()); break;                                                                             // LIST
      case 0x61: { const v = stack.pop(); (stack[stack.length - 1] as Value[]).push(v); break; }                           // APPEND
      case 0x65: { const items = popMark(); (stack[stack.length - 1] as Value[]).push(...items); break; }                  // APPENDS
      case 0x73: { const v = stack.pop(), k = stack.pop(); (stack[stack.length - 1] as Map<Value, Value>).set(k, v); break; } // SETITEM
      case 0x75: { const items = popMark(), m = stack[stack.length - 1] as Map<Value, Value>; for (let i = 0; i < items.length; i += 2) m.set(items[i], items[i + 1]); break; } // SETITEMS
      case 0x30: stack.pop(); break;
      case 0x32: stack.push(stack[stack.length - 1]); break;
      case 0x51: { const pid = stack.pop() as Value[]; // BINPERSID: ('storage', <torch.FloatStorage>, key, location, numel)
        const cls = pid[1] as Global;
        if (pid[0] !== 'storage' || cls?.module !== 'torch' || !(cls.name in STORAGE_DTYPES)) throw new Error('unsupported tensor storage in the checkpoint');
        stack.push({ type: cls.name, key: String(pid[2]) } as StorageRef); break; }
      case 0x52: { const args = stack.pop() as Value[], fn = stack.pop() as Global; stack.push(callGlobal(fn, args)); break; } // REDUCE
      case 0x62: stack.pop(); break;                                                                                         // BUILD: state of known containers carries nothing we need
      case 0x81: { const args = stack.pop() as Value[], cls = stack.pop() as Global; stack.push(callGlobal(cls, args)); break; } // NEWOBJ
      default: throw new Error(`unsupported pickle opcode 0x${op?.toString(16)} (is this a model checkpoint?)`);
    }
  }
}

/** The only callables a model checkpoint needs. Anything else is refused: this is what makes loading untrusted files safe. */
function callGlobal(g: Global, args: Value[]): Value {
  const id = `${g.module}.${g.name}`;
  if (id === 'collections.OrderedDict') return new Map();
  if (id === 'torch._utils._rebuild_tensor_v2' || id === 'torch._utils._rebuild_tensor') {
    const [storage, offset, size, stride] = args as [StorageRef, number, number[], number[]];
    return { storage, offset, size, stride } as TensorRef;
  }
  if (id === 'torch._utils._rebuild_parameter') return args[0];
  throw new Error(`refusing to load: the checkpoint calls ${id}, which is not part of a plain model file`);
}

function materialise(t: TensorRef, entries: Map<string, () => Buffer>, prefix: string): Tensor {
  const read = entries.get(`${prefix}data/${t.storage.key}`);
  if (!read) throw new Error(`tensor data ${t.storage.key} is missing from the checkpoint`);
  const bytes = read(), kind = t.storage.type, width = STORAGE_DTYPES[kind];
  if (!width) throw new Error(`unsupported tensor type ${kind}`);
  const n = t.size.reduce((a, b) => a * b, 1), out = new Float32Array(n);
  const at = (i: number): number => {
    switch (kind) {
      case 'FloatStorage': return bytes.readFloatLE(i * 4);
      case 'HalfStorage': return half(bytes.readUInt16LE(i * 2));
      case 'BFloat16Storage': { const b = Buffer.alloc(4); b.writeUInt16LE(bytes.readUInt16LE(i * 2), 2); return b.readFloatLE(0); }
      default: return bytes.readDoubleLE(i * 8);
    }
  };
  const contiguous = t.stride.every((s, i) => s === t.size.slice(i + 1).reduce((a, b) => a * b, 1) || t.size[i] === 1);
  if (contiguous && kind === 'FloatStorage') Buffer.from(out.buffer).set(bytes.subarray(t.offset * 4, (t.offset + n) * 4)); // plain copy: the common case and by far the largest
  else if (contiguous) for (let i = 0; i < n; i++) out[i] = at(t.offset + i);
  else {
    const idx = new Array(t.size.length).fill(0);
    for (let i = 0; i < n; i++) {
      out[i] = at(t.offset + idx.reduce((s, x, d) => s + x * t.stride[d], 0));
      for (let d = idx.length - 1; d >= 0; d--) { if (++idx[d] < t.size[d]) break; idx[d] = 0; }
    }
  }
  return { dims: t.size, data: out };
}

export function readPth(file: Buffer): Checkpoint {
  const entries = readZip(file);
  const pkl = [...entries.keys()].find(k => k === 'data.pkl' || k.endsWith('/data.pkl'));
  if (!pkl) throw new Error('not a PyTorch checkpoint: no data.pkl');
  const prefix = pkl.slice(0, pkl.length - 'data.pkl'.length);
  const root = materialiseAll(unpickle(entries.get(pkl)!()), entries, prefix);
  if (!(root instanceof Map)) throw new Error('unexpected checkpoint layout');
  const state = (root.get('weight') ?? root.get('model')) as Map<string, Tensor> | undefined;
  if (!(state instanceof Map)) throw new Error('no model weights found in the checkpoint (expected a "weight" entry)');
  return { weights: state, config: root.get('config') as unknown[] | undefined, version: root.get('version') as string | undefined, sr: root.get('sr') as string | number | undefined, f0: root.get('f0') as number | undefined };
}

function materialiseAll(v: Value, entries: Map<string, () => Buffer>, prefix: string): Value {
  if (v && typeof v === 'object' && 'storage' in (v as object) && 'size' in (v as object)) return materialise(v as TensorRef, entries, prefix);
  if (v instanceof Map) { for (const [k, x] of v) v.set(k, materialiseAll(x, entries, prefix)); return v; }
  if (Array.isArray(v)) return v.map(x => materialiseAll(x, entries, prefix));
  return v;
}
