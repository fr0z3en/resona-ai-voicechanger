/** Real-time voice effects on Web Audio. Intensity 0..100; 0 = off. */
export interface FxState { reverb: number; echo: number; robot: number; radio: boolean; bass: number; bright: number }
export const fxDefaults: FxState = { reverb: 0, echo: 0, robot: 0, radio: false, bass: 0, bright: 0 };

export class FxChain {
  readonly input: GainNode; readonly output: GainNode;
  private hp: BiquadFilterNode; private lp: BiquadFilterNode; private bass: BiquadFilterNode; private bright: BiquadFilterNode;
  private rev: GainNode; private echo: GainNode; private robot: GainNode;

  constructor(ctx: AudioContext) {
    this.input = ctx.createGain(); this.output = ctx.createGain();
    this.hp = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 10 });
    this.lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 22000 });
    this.bass = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 140 });
    this.bright = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 6000 });
    const dry = ctx.createGain();
    this.input.connect(this.hp).connect(this.lp).connect(this.bass).connect(this.bright).connect(dry).connect(this.output);

    // reverb: convolution with a synthetic decaying-noise impulse
    const len = Math.floor(ctx.sampleRate * 1.8), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    this.rev = ctx.createGain();
    dry.connect(new ConvolverNode(ctx, { buffer: ir })).connect(this.rev).connect(this.output);

    // echo: delay line with feedback
    const delay = new DelayNode(ctx, { delayTime: 0.28, maxDelayTime: 1 }), fb = ctx.createGain(); fb.gain.value = 0.4;
    this.echo = ctx.createGain();
    dry.connect(delay); delay.connect(fb).connect(delay); delay.connect(this.echo).connect(this.output);

    // robot: ring modulation by a 55 Hz oscillator
    const ring = ctx.createGain(); ring.gain.value = 0;
    const osc = new OscillatorNode(ctx, { frequency: 55 }); osc.connect(ring.gain); osc.start();
    this.robot = ctx.createGain();
    dry.connect(ring).connect(this.robot).connect(this.output);

    this.set(fxDefaults);
  }

  set(s: FxState) {
    this.rev.gain.value = s.reverb / 100 * 0.9;
    this.echo.gain.value = s.echo / 100 * 0.8;
    this.robot.gain.value = s.robot / 100 * 1.4;
    this.bass.gain.value = s.bass; this.bright.gain.value = s.bright;
    this.hp.frequency.value = s.radio ? 420 : 10;
    this.lp.frequency.value = s.radio ? 3400 : 22000;
  }
}
