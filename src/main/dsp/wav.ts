export interface Wav { sampleRate: number; samples: Float32Array } // mono

/** Reads PCM 8/16/24/32-bit or float32 WAV; multi-channel files are mixed down to mono. */
export function readWav(buf: Buffer): Wav {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let fmt = 0, channels = 1, sampleRate = 0, bits = 16, data: Buffer | null = null;
  for (let p = 12; p + 8 <= buf.length;) {
    const id = buf.toString('ascii', p, p + 4), size = buf.readUInt32LE(p + 4), body = p + 8;
    if (id === 'fmt ') { fmt = buf.readUInt16LE(body); channels = buf.readUInt16LE(body + 2); sampleRate = buf.readUInt32LE(body + 4); bits = buf.readUInt16LE(body + 14);
      if (fmt === 0xfffe) fmt = buf.readUInt16LE(body + 24); }
    else if (id === 'data') { data = buf.subarray(body, Math.min(body + size, buf.length)); break; }
    p = body + size + (size & 1);
  }
  if (!data || !sampleRate) throw new Error('WAV has no fmt/data chunk');
  const bytes = bits / 8, frames = Math.floor(data.length / (bytes * channels)), out = new Float32Array(frames);
  const read = (o: number): number => {
    if (fmt === 3) return bits === 32 ? data!.readFloatLE(o) : data!.readDoubleLE(o);
    if (bits === 8) return (data!.readUInt8(o) - 128) / 128;
    if (bits === 16) return data!.readInt16LE(o) / 32768;
    if (bits === 24) return data!.readIntLE(o, 3) / 8388608;
    if (bits === 32) return data!.readInt32LE(o) / 2147483648;
    throw new Error(`unsupported WAV: ${bits}-bit format ${fmt}`);
  };
  for (let i = 0; i < frames; i++) { let s = 0; for (let c = 0; c < channels; c++) s += read((i * channels + c) * bytes); out[i] = s / channels; }
  return { sampleRate, samples: out };
}

/** Writes 16-bit mono PCM. */
export function writeWav(w: Wav): Buffer {
  const n = w.samples.length, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(w.sampleRate, 24); buf.writeUInt32LE(w.sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(w.samples[i] * 32767))), 44 + i * 2);
  return buf;
}
