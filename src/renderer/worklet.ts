// Runs in the AudioWorklet thread. 'capture' sends 20 ms blocks out; 'play' plays what it gets back.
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

class Play extends AudioWorkletProcessor {
  private ring = new Float32Array(sampleRate); // 1 s ring buffer
  private r = 0; private w = 0; private fill = 0;
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<Float32Array>) => {
      for (const s of e.data) {
        if (this.fill === this.ring.length) { this.r = (this.r + 1) % this.ring.length; this.fill--; }
        this.ring[this.w] = s; this.w = (this.w + 1) % this.ring.length; this.fill++;
      }
    };
  }
  process(_i: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0][0];
    for (let i = 0; i < out.length; i++) {
      if (this.fill > 0) { out[i] = this.ring[this.r]; this.r = (this.r + 1) % this.ring.length; this.fill--; }
      else out[i] = 0;
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    return true;
  }
}

registerProcessor('capture', Capture);
registerProcessor('play', Play);
