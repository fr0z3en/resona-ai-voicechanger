// Simulates the live path: feeds a wav to RealtimeConverter in 20 ms blocks, in real time or as fast as possible.
//   node dist-tools/stream.js --in speech.wav --voice voice.onnx --out out.wav [--device cpu|dml:0] [--chunk 200] [--extra 500] [--pitch 0] [--realtime]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readWav, writeWav } from '../src/main/dsp/wav';
import { resample } from '../src/main/dsp/resample';
import { Embedder, PitchExtractor } from '../src/main/rvc/extractors';
import { RvcPipeline } from '../src/main/rvc/pipeline';
import { defaultParams, RealtimeConverter } from '../src/main/rvc/realtime';
import { VoiceModel } from '../src/main/rvc/voice';

const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

(async () => {
  const device = arg('device', 'cpu')!, models = arg('models', '.models')!, realtime = process.argv.includes('--realtime');
  const wav = readWav(readFileSync(arg('in')!)), in48 = resample(wav.samples, wav.sampleRate, 48000);
  const voice = await VoiceModel.load(arg('voice')!, device); // the voice decides which feature extractor it needs
  const embedder = await Embedder.load(join(models, voice.dim === 256 ? 'vec-256-layer-9.onnx' : 'vec-768-layer-12.onnx'), device);
  const extractor = await PitchExtractor.load(join(models, 'rmvpe.onnx'), device);
  const pipe = new RvcPipeline(embedder, extractor, voice);
  const params = { ...defaultParams, chunkMs: Number(arg('chunk', '200')), extraMs: Number(arg('extra', '500')), synthExtraMs: Number(arg('synth', '200')), pitchShift: Number(arg('pitch', '0')) };

  const pieces: Float32Array[] = []; let firstOut = -1; const t0 = performance.now();
  const conv = new RealtimeConverter(pipe, pcm => { if (firstOut < 0) firstOut = performance.now() - t0; pieces.push(pcm); }, params);
  // warm up with the exact window shape so DirectML compiles its kernels before timing starts
  await pipe.convert(new Float32Array((params.extraMs + params.chunkMs + params.lookMs) * 16));
  const t1 = performance.now();
  for (let i = 0; i + 960 <= in48.length; i += 960) { conv.push(in48.subarray(i, i + 960)); if (realtime) await sleep(20); else if (i % 9600 === 0) await sleep(0); }
  while (pieces.reduce((n, p) => n + p.length, 0) < in48.length - 48 * (params.chunkMs + params.lookMs) - 960) { await sleep(20); if (performance.now() - t1 > 120000) break; }
  conv.close();
  const total = pieces.reduce((n, p) => n + p.length, 0), out = new Float32Array(total); let o = 0; for (const p of pieces) { out.set(p, o); o += p.length; }
  const s = conv.stats;
  console.log(`device ${device}, chunk ${params.chunkMs} ms, extra ${params.extraMs} ms, voice ${voice.sampleRate} Hz`);
  console.log(`steps ${s.steps}, silent ${s.silent}, skipped ${s.skipped}; step ${s.stepMs.toFixed(0)} ms (max ${s.maxMs.toFixed(0)} ms)  → real-time factor ${s.rtf.toFixed(2)} (must stay below 1.0)`);
  console.log(`algorithmic latency ${conv.latencyMs} ms + step time; first output after ${(firstOut).toFixed(0)} ms; produced ${(total / 48000).toFixed(2)} s from ${(in48.length / 48000).toFixed(2)} s`);
  writeFileSync(arg('out')!, writeWav({ sampleRate: 48000, samples: out }));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
