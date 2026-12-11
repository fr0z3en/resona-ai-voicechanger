// Builds a conversion template (graph without weights) from a full RVC ONNX voice.
//   node dist-tools/make-template.js --in voice.onnx --out assets/templates/rvc-40k.bin.gz
import { readFileSync, writeFileSync } from 'node:fs';
import { makeTemplate, packTemplate } from '../src/main/convert/template';

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const input = arg('in'), out = arg('out');
if (!input || !out) { console.error('usage: make-template --in voice.onnx --out template.bin.gz'); process.exit(1); }
const t = makeTemplate(readFileSync(input)), packed = packTemplate(t);
writeFileSync(out, packed);
console.log(`template ${(t.length / 1e6).toFixed(2)} MB, packed ${(packed.length / 1e6).toFixed(2)} MB -> ${out}`);
