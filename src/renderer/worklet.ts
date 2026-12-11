// Runs in the AudioWorklet thread. 'capture' sends 20 ms blocks out; 'play' plays what comes back.
declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor { port: MessagePort; constructor(); }

const BLOCK = 960;

class Capture extends AudioWorkletProcessor {
  private buf = new Float32Array(BLOCK);
  private n = 0;
  process(inputs: Float32Array[][]): boolean {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === BLOCK) { this.port.postMessage(this.buf.slice()); this.n = 0; }
    }
    return true;
  }
}

/**
 * Plays converted audio from a ring buffer. Converted audio arrives in bursts (one per processing step), so a
 * small safety margin of silence is inserted whenever playback (re)starts: if the next burst is a few milliseconds late
 * the listener hears continuous audio instead of a click. After an underrun the margin is re-inserted.
 */
class Play extends AudioWorkletProcessor {
  private ring = new Float32Array(sampleRate * 2);
  private r = 0; private w = 0; private fill = 0;
  private waiting = true; private marginSamples = Math.round(sampleRate * 0.02);
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<Float32Array | { margin: number }>) => {
      const d = e.data;
      if ('margin' in d) { this.marginSamples = Math.round((d.margin / 1000) * sampleRate); return; }
      if (this.waiting) { this.waiting = false; this.write(new Float32Array(this.marginSamples)); }
      this.write(d);
    };
  }
  private write(data: Float32Array) {
    for (let i = 0; i < data.length; i++) {
      if (this.fill === this.ring.length) { this.r = (this.r + 1) % this.ring.length; this.fill--; } // overflow: drop the oldest
      this.ring[this.w] = data[i]; this.w = (this.w + 1) % this.ring.length; this.fill++;
    }
  }
  process(_i: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0][0];
    for (let i = 0; i < out.length; i++) {
      if (this.fill > 0) { out[i] = this.ring[this.r]; this.r = (this.r + 1) % this.ring.length; this.fill--; }
      else { out[i] = 0; this.waiting = true; }
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    return true;
  }
}

registerProcessor('capture', Capture);
registerProcessor('play', Play);
