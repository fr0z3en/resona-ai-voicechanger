import { gunzipSync, gzipSync } from 'node:zlib';
import { field, int, str, valueInfo } from '../onnxbench';
import { fields, text, type Field } from './proto';
import type { Tensor } from './torchpth';

/**
 * An RVC voice exported to ONNX has the same graph for every voice of one sample rate; only the weights differ,
 * and every weight keeps its PyTorch parameter name. So a "template" is such a model with the weight data removed,
 * and converting a `.pth` means filling the template with the tensors of that checkpoint, matched by name and shape.
 */
const FLOAT = 1;

interface TensorHeader { name: string; dims: number[]; type: number; raw: Field | null }

function readTensor(buf: Buffer, g: Field): TensorHeader {
  const h: TensorHeader = { name: '', dims: [], type: FLOAT, raw: null };
  for (const t of fields(buf, g.s!, g.e!)) {
    if (t.f === 8) h.name = text(buf, t);
    else if (t.f === 1) { if (t.w === 0) h.dims.push(Number(t.v)); else { let p = t.s!; while (p < t.e!) { let r = 0n, s = 0n; for (;;) { const b = buf[p++]; r |= BigInt(b & 127) << s; if (!(b & 128)) break; s += 7n; } h.dims.push(Number(r)); } } } // packed or not
    else if (t.f === 2) h.type = Number(t.v);
    else if (t.f === 9) h.raw = t;
  }
  return h;
}

const encodeTensor = (name: string, dims: number[], type: number, raw?: Buffer) =>
  Buffer.concat([...dims.map(d => int(1, d)), int(2, type), str(8, name), ...(raw ? [field(9, raw)] : [])]);

/** Remove the weight data from every initializer of a full model, keeping names, shapes and types. */
export function makeTemplate(onnx: Buffer): Buffer {
  return rewriteGraph(onnx, (g, buf) => {
    if (g.f !== 5) return null;
    const t = readTensor(buf, g);
    return field(5, encodeTensor(t.name, t.dims, t.type));
  });
}

/** Weights stored in a full model, by parameter name (float32 only). */
export function extractWeights(onnx: Buffer): Map<string, Tensor> {
  const out = new Map<string, Tensor>();
  for (const m of fields(onnx)) if (m.f === 7) for (const g of fields(onnx, m.s!, m.e!)) if (g.f === 5) {
    const t = readTensor(onnx, g);
    if (t.type !== FLOAT || !t.raw) continue;
    const bytes = onnx.subarray(t.raw.s, t.raw.e), data = new Float32Array(bytes.length / 4);
    Buffer.from(data.buffer).set(bytes);
    out.set(t.name, { dims: t.dims, data });
  }
  return out;
}

function rewriteGraph(onnx: Buffer, edit: (g: Field, buf: Buffer) => Buffer | null): Buffer {
  const parts: Buffer[] = [];
  for (const m of fields(onnx)) {
    if (m.f !== 7) { parts.push(onnx.subarray(m.start, m.end)); continue; }
    const graph: Buffer[] = [];
    for (const g of fields(onnx, m.s!, m.e!)) graph.push(edit(g, onnx) ?? onnx.subarray(g.start, g.end));
    parts.push(field(7, Buffer.concat(graph)));
  }
  return Buffer.concat(parts);
}

export const packTemplate = (t: Buffer) => gzipSync(t, { level: 9 });
export const unpackTemplate = (t: Buffer) => gunzipSync(t);

// weights whose shape legitimately differs between voices of the same sample rate
const FLEXIBLE: Record<string, number> = { 'emb_g.weight': 0, 'enc_p.emb_phone.weight': 1 };

/**
 * Fill a template with a checkpoint's weights. Every parameter of the template must be present with the same shape
 * (except the speaker table and the feature width, which vary with the voice); extra checkpoint entries such as the
 * training-only posterior encoder are ignored.
 */
export function fillTemplate(template: Buffer, weights: Map<string, Tensor>): Buffer {
  const missing: string[] = [], wrong: string[] = [];
  let featureWidth = 0;
  const out = rewriteGraph(template, (g, buf) => {
    if (g.f === 5) {
      const t = readTensor(buf, g);
      if (t.raw) return null;                                   // data kept in the template: not a weight
      const w = weights.get(t.name);
      if (!w) { missing.push(t.name); return null; }
      const flex = FLEXIBLE[t.name];
      const same = w.dims.length === t.dims.length && w.dims.every((d, i) => d === t.dims[i] || i === flex);
      if (!same) { wrong.push(`${t.name}: expected [${t.dims}], got [${w.dims}]`); return null; }
      if (t.name === 'enc_p.emb_phone.weight') featureWidth = w.dims[1];
      return field(5, encodeTensor(t.name, w.dims, FLOAT, Buffer.from(w.data.buffer, w.data.byteOffset, w.data.byteLength)));
    }
    return null;
  });
  if (missing.length) throw new Error(`the checkpoint does not match this voice architecture: missing ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ` and ${missing.length - 4} more` : ''}`);
  if (wrong.length) throw new Error(`the checkpoint does not match this voice architecture: ${wrong.slice(0, 3).join('; ')}`);
  if (!featureWidth) throw new Error('template has no feature embedding');
  return patchPhoneWidth(out, featureWidth);
}

export interface ValueInfo { name: string; dims: (number | string)[] }
export function readValueInfo(buf: Buffer, g: Field): ValueInfo {
  const v: ValueInfo = { name: '', dims: [] };
  for (const f of fields(buf, g.s!, g.e!)) {
    if (f.f === 1) v.name = text(buf, f);
    else if (f.f === 2) for (const tt of fields(buf, f.s!, f.e!)) if (tt.f === 1) for (const s of fields(buf, tt.s!, tt.e!)) if (s.f === 2)
      for (const d of fields(buf, s.s!, s.e!)) if (d.f === 1) for (const x of fields(buf, d.s!, d.e!)) { if (x.f === 1) v.dims.push(Number(x.v)); else if (x.f === 2) v.dims.push(text(buf, x)); }
  }
  return v;
}

function patchPhoneWidth(onnx: Buffer, width: number): Buffer {
  return rewriteGraph(onnx, (g, buf) => {
    if (g.f !== 11) return null;
    const v = readValueInfo(buf, g);
    if (v.name !== 'phone') return null;
    return field(11, valueInfo('phone', [...v.dims.slice(0, -1), width]));
  });
}

/** The input names and the feature width of an exported RVC voice, read without loading it (skips over the weights). */
export function inspectOnnx(onnx: Buffer): { inputs: string[]; featureWidth: number } {
  const inputs: string[] = []; let featureWidth = 0;
  for (const m of fields(onnx)) if (m.f === 7) for (const g of fields(onnx, m.s!, m.e!)) if (g.f === 11) {
    const v = readValueInfo(onnx, g); inputs.push(v.name);
    if (v.name === 'phone') featureWidth = Number(v.dims[v.dims.length - 1]);
  }
  return { inputs, featureWidth };
}
