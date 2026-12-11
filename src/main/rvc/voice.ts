import * as ort from 'onnxruntime-node';
import { createSession } from '../ortutil';
import { coarsePitch } from './pitch';

/** Gaussian noise used by the RVC synthesizer's flow (scaled like the reference implementation). */
function noise(n: number, scale = 0.66666): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 2) {
    const u = 1 - Math.random(), v = Math.random(), r = Math.sqrt(-2 * Math.log(u));
    out[i] = r * Math.cos(2 * Math.PI * v) * scale; if (i + 1 < n) out[i + 1] = r * Math.sin(2 * Math.PI * v) * scale;
  }
  return out;
}

export const RVC_INPUTS = ['phone', 'phone_lengths', 'pitch', 'pitchf', 'ds', 'rnd'];

/** An RVC voice exported to ONNX (the format produced by RVC's "Export ONNX"). */
export class VoiceModel {
  private constructor(private session: ort.InferenceSession, readonly dim: number, public sampleRate: number) {}

  /** Throws a readable error if the file is not an RVC voice with pitch. */
  static async load(path: string, device: string, threads = 0): Promise<VoiceModel> {
    const s = await createSession(path, device, threads);
    const missing = RVC_INPUTS.filter(n => !s.inputNames.includes(n));
    if (missing.length) { await s.release(); throw new Error(`not an RVC voice model with pitch (missing inputs: ${missing.join(', ')})`); }
    const phone = s.inputMetadata.find(m => m.name === 'phone'), last = phone?.isTensor ? phone.shape.at(-1) : undefined;
    const dim = typeof last === 'number' && last > 0 ? last : 768;
    const voice = new VoiceModel(s, dim, 0);
    // One short inference tells us the output sample rate (output samples per 10 ms frame) and warms the session up.
    const frames = 40, silent = await voice.synthesize(new Float32Array(frames * dim), new Float32Array(frames), frames);
    voice.sampleRate = Math.round((silent.length / frames) * 100);
    return voice;
  }

  /**
   * @param phone  [frames, dim] features at 100 frames/s (already upsampled from the 50 fps embedder output)
   * @param f0     [frames] pitch in Hz (0 = unvoiced), already transposed
   */
  async synthesize(phone: Float32Array, f0: Float32Array, frames: number, speaker = 0, coarse?: BigInt64Array): Promise<Float32Array> {
    const out = await this.session.run({
      phone: new ort.Tensor('float32', phone, [1, frames, this.dim]),
      phone_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(frames)]), [1]),
      pitch: new ort.Tensor('int64', coarse ?? coarsePitch(f0), [1, frames]),
      pitchf: new ort.Tensor('float32', f0, [1, frames]),
      ds: new ort.Tensor('int64', BigInt64Array.from([BigInt(speaker)]), [1]),
      rnd: new ort.Tensor('float32', noise(192 * frames), [1, 192, frames]),
    });
    return out[this.session.outputNames[0]].data as Float32Array;
  }
  release() { return this.session.release(); }
}
