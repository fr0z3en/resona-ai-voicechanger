// Offline voice conversion: wav in -> wav out. Used to verify and time the pipeline without the UI.
//   node dist-tools/convert.js --in speech.wav --voice voice.onnx --out out.wav [--pitch 0] [--device cpu|dml:0] [--models .models]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readWav, writeWav } from '../src/main/dsp/wav';
import { resample } from '../src/main/dsp/resample';
import { Embedder, PitchExtractor } from '../src/main/rvc/extractors';
import { RvcPipeline } from '../src/main/rvc/pipeline';
import { VoiceModel } from '../src/main/rvc/voice';

const arg = (name: string, def?: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const need = (name: string) => arg(name) ?? (() => { throw new Error(`missing --${name}`); })();

(async () => {
  const device = arg('device', 'cpu')!, models = arg('models', '.models')!, pitch = Number(arg('pitch', '0'));
  const wav = readWav(readFileSync(need('in')));
  const audio16k = resample(wav.samples, wav.sampleRate, 16000);

  let t = performance.now();
  const voice = await VoiceModel.load(need('voice'), device); // the voice decides which feature extractor it needs
  const embedder = await Embedder.load(join(models, voice.dim === 256 ? 'vec-256-layer-9.onnx' : 'vec-768-layer-12.onnx'), device); // sessions are created one at a time: in parallel they deadlocked DirectML now and then
  const extractor = await PitchExtractor.load(join(models, 'rmvpe.onnx'), device);
  console.log(`models loaded on ${device} in ${(performance.now() - t).toFixed(0)} ms, voice sample rate ${voice.sampleRate} Hz`);

  const pipe = new RvcPipeline(embedder, extractor, voice);
  await pipe.convert(audio16k.subarray(0, 16000)); // warm-up (DirectML compiles kernels on first use)
  t = performance.now();
  const out = await pipe.convert(audio16k, { pitchShift: pitch });
  const ms = performance.now() - t, seconds = audio16k.length / 16000;
  console.log(`converted ${seconds.toFixed(2)} s of audio in ${ms.toFixed(0)} ms  (real-time factor ${(ms / 1000 / seconds).toFixed(3)}; embed+pitch ${pipe.last.embedMs.toFixed(0)} ms, synth ${pipe.last.synthMs.toFixed(0)} ms)`);
  writeFileSync(need('out'), writeWav({ sampleRate: voice.sampleRate, samples: out }));
  console.log(`wrote ${need('out')} (${(out.length / voice.sampleRate).toFixed(2)} s at ${voice.sampleRate} Hz)`);
})().catch(e => { console.error(e); process.exit(1); });
