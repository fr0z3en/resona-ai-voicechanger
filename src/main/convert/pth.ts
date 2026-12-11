import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fillTemplate, unpackTemplate } from './template';
import { readPth } from './torchpth';

export interface PthInfo { version: 'v1' | 'v2'; sampleRate: number; speakers: number }

export const SUPPORTED_RATES = [40000, 48000];

function rateOf(config: unknown[] | undefined, sr: unknown): number {
  const last = config?.[config.length - 1];
  if (typeof last === 'number' && last >= 8000) return last;
  if (typeof sr === 'number') return sr;
  const m = /^(\d+)k$/i.exec(String(sr ?? '')); return m ? Number(m[1]) * 1000 : 0;
}

/** Converts the bytes of an RVC `.pth` voice into an ONNX voice the engine can run. */
/** `sampleRate` overrides the checkpoint's own value (raw training checkpoints do not record it). */
export function convertPth(file: Buffer, templateDir: string, opts: { sampleRate?: number } = {}): { onnx: Buffer; info: PthInfo } {
  const cp = readPth(file);
  const phone = cp.weights.get('enc_p.emb_phone.weight'), spk = cp.weights.get('emb_g.weight');
  if (!phone || !spk) throw new Error('this does not look like an RVC voice model (no enc_p / emb_g weights); training checkpoints (G_*.pth) are not supported, use the small exported model');
  if (cp.f0 === 0 || !cp.weights.has('enc_p.emb_pitch.weight')) throw new Error('voices trained without pitch (no-f0) are not supported');
  const sampleRate = opts.sampleRate ?? rateOf(cp.config, cp.sr);
  if (!SUPPORTED_RATES.includes(sampleRate)) throw new Error(sampleRate ? `${sampleRate / 1000} kHz voices cannot be imported yet (supported: 40 and 48 kHz)` : 'cannot tell the sample rate of this voice');
  const template = unpackTemplate(readFileSync(join(templateDir, `rvc-${sampleRate / 1000}k.bin.gz`)));
  const onnx = fillTemplate(template, cp.weights);
  return { onnx, info: { version: phone.dims[1] === 256 ? 'v1' : 'v2', sampleRate, speakers: spk.dims[0] } };
}
