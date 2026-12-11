// Converts an RVC .pth voice to ONNX without PyTorch.
//   node dist-tools/pth2onnx.js --in model.pth --out voice.onnx [--templates assets/templates]
import { readFileSync, writeFileSync } from 'node:fs';
import { convertPth } from '../src/main/convert/pth';

const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const input = arg('in'), out = arg('out');
if (!input || !out) { console.error('usage: pth2onnx --in model.pth --out voice.onnx [--templates dir] [--rate 40000]'); process.exit(1); }
const t0 = performance.now(), { onnx, info } = convertPth(readFileSync(input), arg('templates', 'assets/templates')!, { sampleRate: arg('rate') ? Number(arg('rate')) : undefined });
writeFileSync(out, onnx);
console.log(`${info.version} voice, ${info.sampleRate / 1000} kHz, ${info.speakers} speaker(s) -> ${out} (${(onnx.length / 1e6).toFixed(1)} MB, ${(performance.now() - t0).toFixed(0)} ms)`);
