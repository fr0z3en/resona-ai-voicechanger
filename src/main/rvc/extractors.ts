import * as ort from 'onnxruntime-node';
import { MelExtractor } from '../dsp/mel';
import { createSession } from '../ortutil';
import { decodeSalience } from './pitch';

/** RMVPE pitch extractor (ONNX). Input: log-mel [1,128,T]; output: salience over 360 pitch bins. */
export class PitchExtractor {
  private mel = new MelExtractor();
  private constructor(private session: ort.InferenceSession) {}
  static async load(path: string, device: string, threads = 0) { return new PitchExtractor(await createSession(path, device, threads)); }

  /** f0 in Hz per 10 ms frame (0 = unvoiced); length is floor(samples / 160) + 1. */
  async extract(audio16k: Float32Array): Promise<Float32Array> {
    const { data, frames } = this.mel.compute(audio16k);
    const padded = Math.ceil(frames / 32) * 32; // the network downsamples by 32 in time
    const input = new Float32Array(128 * padded);
    for (let m = 0; m < 128; m++) input.set(data.subarray(m * frames, (m + 1) * frames), m * padded);
    const out = (await this.session.run({ input: new ort.Tensor('float32', input, [1, 128, padded]) }))[this.session.outputNames[0]];
    return decodeSalience(out.data as Float32Array, frames, out.dims[out.dims.length - 1]);
  }
  release() { return this.session.release(); }
}

/** ContentVec / HuBERT phonetic feature extractor (ONNX). Input: 16 kHz audio; output: features at 50 frames/s. */
export class Embedder {
  private constructor(private session: ort.InferenceSession, readonly dim: number) {}
  static async load(path: string, device: string, threads = 0) {
    const s = await createSession(path, device, threads);
    const m = s.outputMetadata[0], last = m?.isTensor ? m.shape.at(-1) : undefined;
    const dim = typeof last === 'number' && last > 0 ? last : 768;
    return new Embedder(s, dim);
  }

  async embed(audio16k: Float32Array): Promise<{ data: Float32Array; frames: number }> {
    const out = (await this.session.run({ [this.session.inputNames[0]]: new ort.Tensor('float32', audio16k, [1, 1, audio16k.length]) }))[this.session.outputNames[0]];
    const data = out.data as Float32Array;
    return { data, frames: data.length / this.dim };
  }
  release() { return this.session.release(); }
}
