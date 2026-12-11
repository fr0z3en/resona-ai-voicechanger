/** Pitch handling for RVC: RMVPE salience decoding and the coarse mel quantisation the voice model was trained with. */

const CENTS_OFFSET = 1997.3794084376191;
const F0_MIN = 50, F0_MAX = 1100;
const MEL_MIN = 1127 * Math.log(1 + F0_MIN / 700), MEL_MAX = 1127 * Math.log(1 + F0_MAX / 700);

/**
 * RMVPE outputs, per 10 ms frame, a salience for each of 360 pitch bins spaced 20 cents apart.
 * The pitch is the salience-weighted mean of the 9 bins around the strongest one; frames whose
 * strongest bin is below `threshold` are unvoiced (0 Hz).
 */
export function decodeSalience(salience: Float32Array, frames: number, bins = 360, threshold = 0.03): Float32Array {
  const f0 = new Float32Array(frames);
  for (let t = 0; t < frames; t++) {
    const row = t * bins;
    let center = 0, max = -Infinity;
    for (let b = 0; b < bins; b++) if (salience[row + b] > max) { max = salience[row + b]; center = b; }
    if (max <= threshold) continue;
    let weighted = 0, sum = 0;
    for (let b = Math.max(0, center - 4); b <= Math.min(bins - 1, center + 4); b++) {
      weighted += salience[row + b] * (20 * b + CENTS_OFFSET); sum += salience[row + b];
    }
    const hz = 10 * Math.pow(2, weighted / sum / 1200);
    f0[t] = hz > 10.0001 ? hz : 0;
  }
  return f0;
}

export const shiftSemitones = (f0: Float32Array, semitones: number): Float32Array => {
  if (semitones === 0) return f0;
  const k = Math.pow(2, semitones / 12), out = new Float32Array(f0.length);
  for (let i = 0; i < f0.length; i++) out[i] = f0[i] * k;
  return out;
};

/** Hz → integer class 1..255 (1 = unvoiced / lowest), as in RVC's get_f0 post-processing. */
export function coarsePitch(f0: Float32Array): BigInt64Array {
  const out = new BigInt64Array(f0.length);
  for (let i = 0; i < f0.length; i++) {
    let mel = 1127 * Math.log(1 + f0[i] / 700);
    if (mel > 0) mel = ((mel - MEL_MIN) * 254) / (MEL_MAX - MEL_MIN) + 1;
    out[i] = BigInt(Math.min(255, Math.max(1, Math.round(mel <= 1 ? 1 : mel))));
  }
  return out;
}
