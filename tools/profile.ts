// Per-stage timing of one conversion window in steady state.
//   node dist-tools/profile.js --voice voice.onnx [--device dml:0] [--window 780] [--models .models]
import { join } from 'node:path';
import { Embedder, PitchExtractor } from '../src/main/rvc/extractors';
import { upsample2x } from '../src/main/rvc/pipeline';
import { VoiceModel } from '../src/main/rvc/voice';

const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const time = async (f: () => Promise<unknown>, runs = 15) => { await f(); await f(); const t = performance.now(); for (let i = 0; i < runs; i++) await f(); return (performance.now() - t) / runs; };

(async () => {
  const device = arg('device', 'cpu')!, models = arg('models', '.models')!, ms = Number(arg('window', '780'));
  const [emb, pit, voice] = await Promise.all([Embedder.load(join(models, 'vec-768-layer-12.onnx'), device), PitchExtractor.load(join(models, 'rmvpe.onnx'), device), VoiceModel.load(arg('voice')!, device)]);
  const n = ms * 16, audio = Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin(i * 0.05) * Math.sin(i * 0.0007));
  const frames = Math.floor(n / 160) - 2, feats = upsample2x(new Float32Array((frames / 2) * 768), frames / 2, 768), f0 = new Float32Array(frames).fill(180);
  console.log(`device ${device}, window ${ms} ms (${frames} frames)`);
  console.log(`  embedder  ${(await time(() => emb.embed(audio))).toFixed(1)} ms`);
  console.log(`  pitch     ${(await time(() => pit.extract(audio))).toFixed(1)} ms`);
  console.log(`  synth     ${(await time(() => voice.synthesize(feats, f0, frames))).toFixed(1)} ms`);
  console.log(`  both extractors in parallel ${(await time(() => Promise.all([emb.embed(audio), pit.extract(audio)]))).toFixed(1)} ms`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
