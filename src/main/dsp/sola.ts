/**
 * Waveform-similarity overlap-add (SOLA) helpers for joining consecutive conversion windows.
 * Every window is synthesised independently, so voiced excitation starts at an arbitrary phase;
 * a plain crossfade would then cancel or comb-filter. We search a short range for the offset where the
 * new segment best lines up with the held-back tail and crossfade there.
 */
export function bestOffset(tail: Float32Array, seg: Float32Array, search: number): number {
  let best = 0, bestScore = -Infinity;
  const n = tail.length;
  for (let o = 0; o <= search; o++) {
    let dot = 0, energy = 1e-8;
    for (let i = 0; i < n; i++) { const s = seg[o + i]; dot += tail[i] * s; energy += s * s; }
    const score = dot / Math.sqrt(energy);
    if (score > bestScore) { bestScore = score; best = o; }
  }
  return best;
}

/** Raised-cosine crossfade of equal-length arrays: fades `from` out and `to` in. */
export function crossfade(from: Float32Array, to: Float32Array, out: Float32Array, outOffset = 0): void {
  const n = from.length;
  for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / n); out[outOffset + i] = from[i] * (1 - w) + to[i] * w; }
}
