// End-to-end check with the real networks. Skipped when the models are not on disk (as in CI):
//   put rmvpe.onnx, vec-768-layer-12.onnx, voice-test.onnx and samples/speech-en.wav in .models/ (or set RESONA_MODELS).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resample } from '../src/main/dsp/resample';
import { readWav } from '../src/main/dsp/wav';
import { Embedder, PitchExtractor } from '../src/main/rvc/extractors';
import { RvcPipeline } from '../src/main/rvc/pipeline';
import { VoiceModel } from '../src/main/rvc/voice';

const dir = process.env.RESONA_MODELS ?? '.models';
const files = ['rmvpe.onnx', 'vec-768-layer-12.onnx', 'voice-test.onnx', 'samples/speech-en.wav'].map(f => join(dir, f));
const have = files.every(existsSync);

test('real models: converted speech follows the input pitch contour', { skip: have ? false : 'models not present', timeout: 120000 }, async () => {
  const [rmvpe, vec, voiceFile, wavFile] = files;
  const [emb, pit, voice] = await Promise.all([Embedder.load(vec, 'cpu'), PitchExtractor.load(rmvpe, 'cpu'), VoiceModel.load(voiceFile, 'cpu')]);
  const w = readWav(readFileSync(wavFile)), input = resample(w.samples, w.sampleRate, 16000).subarray(0, 16000 * 4);
  try {
    const out = await new RvcPipeline(emb, pit, voice).convert(input);

    assert.ok([32000, 40000, 48000].includes(voice.sampleRate), `unexpected voice rate ${voice.sampleRate}`);
    assert.ok(Math.abs(out.length / voice.sampleRate - 4) < 0.05, `duration ${out.length / voice.sampleRate}s`);
    assert.ok(out.every(Number.isFinite));

    const [fa, fb] = [await pit.extract(input), await pit.extract(resample(out, voice.sampleRate, 16000))];
    const pairs: [number, number][] = []; for (let i = 0; i < Math.min(fa.length, fb.length); i++) if (fa[i] > 0 && fb[i] > 0) pairs.push([Math.log2(fa[i]) * 12, Math.log2(fb[i]) * 12]);
    assert.ok(pairs.length > 100, `only ${pairs.length} voiced frames in common`);
    const mean = (k: 0 | 1) => pairs.reduce((s, p) => s + p[k], 0) / pairs.length, ma = mean(0), mb = mean(1);
    let sab = 0, saa = 0, sbb = 0; for (const [a, b] of pairs) { sab += (a - ma) * (b - mb); saa += (a - ma) ** 2; sbb += (b - mb) ** 2; }
    const r = sab / Math.sqrt(saa * sbb);
    assert.ok(r > 0.9, `pitch contour correlation ${r.toFixed(3)}`);
  } finally { await Promise.all([emb.release(), pit.release(), voice.release()]); } // native threads must not outlive the test
});
