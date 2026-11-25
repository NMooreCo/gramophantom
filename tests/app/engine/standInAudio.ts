// A small, sample-accurate stand-in for BaseAudioContext, for node tests (node has no Web Audio).
// It really renders: the graph is evaluated into one mono Float32Array at 48 kHz.
//
// What it models:
//   GainNode              gain automation: setValueAtTime, linearRampToValueAtTime,
//                         exponentialRampToValueAtTime, setTargetAtTime, cancelScheduledValues,
//                         cancelAndHoldAtTime (Chromium behaviour; Firefox lacks it)
//   AudioBufferSourceNode start(when, offset, duration), stop, loop, loopStart/loopEnd,
//                         playbackRate and detune (constant or automated), linear interpolation,
//                         channel 0 only (all buffers in these tests are mono)
//   OscillatorNode        sine, sawtooth, square, triangle (naive, not band-limited);
//                         frequency and detune constant or automated; phase is integrated per sample
//   BiquadFilterNode      PASSES THROUGH. It does not filter. Parameters are stored and ignored.
//   DynamicsCompressorNode PASSES THROUGH. It does not compress. Parameters are stored and ignored.
//   destination           sums its inputs
//
// Audio-rate modulation: connecting a node to an AudioParam sums that node's output into the
// param's value per sample (param value or automation, plus the connected signals), as Web Audio does.
// The oscillator reads frequency and detune this way, so FM and vibrato render. A filter that is
// modulated this way still passes through.
//
// What it does not model: stereo, block-size quantisation of automation (events are evaluated at the exact sample time).

export const STAND_IN_RATE = 48000;

interface AutoEvent {
  kind: "set" | "linear" | "exp" | "target";
  time: number;
  value: number;
  tc: number;
}

type State =
  | { kind: "const"; v: number }
  | { kind: "target"; from: number; target: number; tc: number; t0: number };

function stateValue(s: State, t: number): number {
  if (s.kind === "const") return s.v;
  return s.target + (s.from - s.target) * Math.exp(-(t - s.t0) / s.tc);
}

export class StandInParam {
  private base: number;
  private events: AutoEvent[] = [];
  /** Nodes connected to this param: their rendered output is summed into the value per sample. */
  readonly inputs = new Set<{ render(): Float32Array }>();

  constructor(initial: number) {
    this.base = initial;
  }

  get value(): number {
    return this.base;
  }
  set value(v: number) {
    this.base = v;
  }

  private add(e: AutoEvent): StandInParam {
    let i = this.events.length;
    while (i > 0 && (this.events[i - 1] as AutoEvent).time > e.time) i--;
    this.events.splice(i, 0, e);
    return this;
  }
  setValueAtTime(value: number, time: number): StandInParam {
    return this.add({ kind: "set", time, value, tc: 0 });
  }
  linearRampToValueAtTime(value: number, time: number): StandInParam {
    return this.add({ kind: "linear", time, value, tc: 0 });
  }
  exponentialRampToValueAtTime(value: number, time: number): StandInParam {
    return this.add({ kind: "exp", time, value, tc: 0 });
  }
  setTargetAtTime(value: number, time: number, timeConstant: number): StandInParam {
    return this.add({ kind: "target", time, value, tc: Math.max(1e-9, timeConstant) });
  }
  /** As Web Audio: linear interpolation between the curve's values over [time, time + duration]. */
  setValueCurveAtTime(curve: ArrayLike<number>, time: number, duration: number): StandInParam {
    const n = curve.length;
    if (n === 0) return this;
    this.add({ kind: "set", time, value: curve[0] as number, tc: 0 });
    for (let i = 1; i < n; i++) this.add({ kind: "linear", time: time + (duration * i) / (n - 1), value: curve[i] as number, tc: 0 });
    return this;
  }
  cancelScheduledValues(time: number): StandInParam {
    this.events = this.events.filter((e) => e.time < time);
    return this;
  }
  cancelAndHoldAtTime(time: number): StandInParam {
    const v = this.at(time);
    this.events = this.events.filter((e) => e.time <= time);
    return this.add({ kind: "set", time, value: v, tc: 0 });
  }

  /** The parameter's value at time t (seconds). */
  at(t: number): number {
    let state: State = { kind: "const", v: this.base };
    let anchorT = 0;
    let anchorV = this.base;
    let next: AutoEvent | null = null;
    for (const e of this.events) {
      if (e.time > t) {
        next = e;
        break;
      }
      if (e.kind === "target") {
        const from = stateValue(state, e.time);
        state = { kind: "target", from, target: e.value, tc: e.tc, t0: e.time };
        anchorV = from;
      } else {
        state = { kind: "const", v: e.value };
        anchorV = e.value;
      }
      anchorT = e.time;
    }
    if (next !== null && (next.kind === "linear" || next.kind === "exp")) {
      if (next.time <= anchorT) return next.value;
      const f = (t - anchorT) / (next.time - anchorT);
      if (next.kind === "linear") return anchorV + (next.value - anchorV) * f;
      if (anchorV > 0 && next.value > 0) return anchorV * Math.pow(next.value / anchorV, f);
      return anchorV;
    }
    return stateValue(state, t);
  }

  /** One value per sample, at time n / sampleRate. */
  values(length: number, sampleRate: number): Float32Array {
    const out = new Float32Array(length);
    if (this.events.length === 0) out.fill(this.base);
    else for (let n = 0; n < length; n++) out[n] = this.at(n / sampleRate);
    for (const input of this.inputs) {
      const x = input.render();
      for (let n = 0; n < length; n++) out[n] = (out[n] as number) + (x[n] as number);
    }
    return out;
  }

  get automated(): boolean {
    return this.events.length > 0;
  }
}

export class StandInBuffer {
  readonly duration: number;
  private readonly data: Float32Array[];
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
    channels?: Float32Array[],
  ) {
    this.data = channels ?? Array.from({ length: numberOfChannels }, () => new Float32Array(length));
    this.duration = length / sampleRate;
  }
  getChannelData(c: number): Float32Array {
    return this.data[c] as Float32Array;
  }
  copyToChannel(src: Float32Array, c: number, offset = 0): void {
    (this.data[c] as Float32Array).set(src, offset);
  }
}

abstract class StandInNode {
  private readonly inputs = new Set<StandInNode>();
  private readonly outputs = new Set<StandInNode>();
  private readonly paramOutputs = new Set<StandInParam>();
  private cache: Float32Array | null = null;
  constructor(protected readonly ctx: StandInContext) {}

  connect<T>(dest: T): T {
    if (dest instanceof StandInParam) {
      dest.inputs.add(this);
      this.paramOutputs.add(dest);
      return dest;
    }
    const d = dest as unknown as StandInNode;
    d.inputs.add(this);
    this.outputs.add(d);
    return dest;
  }
  disconnect(): void {
    for (const o of this.outputs) o.inputs.delete(this);
    this.outputs.clear();
    for (const p of this.paramOutputs) p.inputs.delete(this);
    this.paramOutputs.clear();
  }

  render(): Float32Array {
    if (this.cache !== null) return this.cache;
    const sum = new Float32Array(this.ctx.length);
    for (const input of this.inputs) {
      const x = input.render();
      for (let i = 0; i < sum.length; i++) sum[i] = (sum[i] as number) + (x[i] as number);
    }
    this.cache = this.process(sum);
    return this.cache;
  }
  protected abstract process(input: Float32Array): Float32Array;
}

export class StandInGain extends StandInNode {
  readonly gain = new StandInParam(1);
  protected process(input: Float32Array): Float32Array {
    const g = this.gain.values(this.ctx.length, this.ctx.sampleRate);
    const out = new Float32Array(input.length);
    for (let i = 0; i < out.length; i++) out[i] = (input[i] as number) * (g[i] as number);
    return out;
  }
}

/** Pass-through. Stores the usual parameters, uses none of them. */
export class StandInBiquad extends StandInNode {
  type = "lowpass";
  readonly frequency = new StandInParam(350);
  readonly Q = new StandInParam(1);
  readonly detune = new StandInParam(0);
  readonly gain = new StandInParam(0);
  protected process(input: Float32Array): Float32Array {
    return input;
  }
}

/** Pass-through. Stores the usual parameters, uses none of them. */
export class StandInCompressor extends StandInNode {
  readonly threshold = new StandInParam(-24);
  readonly knee = new StandInParam(30);
  readonly ratio = new StandInParam(12);
  readonly attack = new StandInParam(0.003);
  readonly release = new StandInParam(0.25);
  protected process(input: Float32Array): Float32Array {
    return input;
  }
}

/** A delay line: output[n] = input at (n - delayTime(n) * sampleRate), linearly interpolated (the-program tape stop). */
export class StandInDelay extends StandInNode {
  readonly delayTime = new StandInParam(0);
  constructor(ctx: StandInContext, readonly maxDelayTime: number) {
    super(ctx);
  }
  protected process(input: Float32Array): Float32Array {
    const sr = this.ctx.sampleRate;
    const d = this.delayTime.values(input.length, sr);
    const out = new Float32Array(input.length);
    for (let n = 0; n < out.length; n++) {
      const pos = n - Math.min(this.maxDelayTime, Math.max(0, d[n] as number)) * sr;
      if (pos < 0) continue;
      const k = Math.floor(pos);
      const f = pos - k;
      const a = input[k] ?? 0;
      const b = input[k + 1] ?? 0;
      out[n] = a + (b - a) * f;
    }
    return out;
  }
}

export class StandInDestination extends StandInNode {
  protected process(input: Float32Array): Float32Array {
    return input;
  }
}

abstract class StandInSource extends StandInNode {
  onended: (() => void) | null = null;
  protected startAt: number | null = null;
  protected stopAt: number | null = null;
  protected offset = 0;
  protected span: number | undefined = undefined;
  start(when = 0, offset = 0, duration?: number): void {
    this.startAt = when;
    this.offset = offset;
    this.span = duration;
  }
  stop(when = 0): void {
    this.stopAt = this.stopAt === null ? when : Math.min(this.stopAt, when);
  }
}

export class StandInOscillator extends StandInSource {
  type: "sine" | "sawtooth" | "square" | "triangle" = "sine";
  readonly frequency = new StandInParam(440);
  readonly detune = new StandInParam(0);

  protected process(): Float32Array {
    const n = this.ctx.length;
    const sr = this.ctx.sampleRate;
    const out = new Float32Array(n);
    if (this.startAt === null) return out;
    const freq = this.frequency.values(n, sr);
    const det = this.detune.values(n, sr);
    let phase = 0;
    for (let i = Math.max(0, Math.ceil(this.startAt * sr - 1e-9)); i < n; i++) {
      if (this.stopAt !== null && i / sr >= this.stopAt) break;
      const p = phase - Math.floor(phase);
      let s: number;
      switch (this.type) {
        case "sine": s = Math.sin(2 * Math.PI * p); break;
        case "sawtooth": s = 2 * (p - Math.floor(p + 0.5)); break;
        case "square": s = p < 0.5 ? 1 : -1; break;
        default: s = p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
      }
      out[i] = s;
      phase += ((freq[i] as number) * Math.pow(2, (det[i] as number) / 1200)) / sr;
    }
    return out;
  }
}

export class StandInBufferSource extends StandInSource {
  buffer: StandInBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  readonly playbackRate = new StandInParam(1);
  readonly detune = new StandInParam(0);

  protected process(): Float32Array {
    const n = this.ctx.length;
    const sr = this.ctx.sampleRate;
    const out = new Float32Array(n);
    const buf = this.buffer;
    if (this.startAt === null || buf === null || buf.length === 0) return out;
    const data = buf.getChannelData(0);
    const bsr = buf.sampleRate;
    const rate = this.playbackRate.values(n, sr);
    const det = this.detune.values(n, sr);
    let pos = this.offset * bsr;
    const endFrame = this.span === undefined ? buf.length : Math.min(buf.length, (this.offset + this.span) * bsr);
    const ls = this.loopStart * bsr;
    const le = this.loopEnd > 0 && this.loopEnd < buf.duration ? this.loopEnd * bsr : buf.length;
    for (let i = Math.max(0, Math.ceil(this.startAt * sr - 1e-9)); i < n; i++) {
      if (this.stopAt !== null && i / sr >= this.stopAt) break;
      if (this.loop) {
        while (pos >= le) pos -= le - ls;
      } else if (pos >= endFrame) {
        break;
      }
      const k = Math.floor(pos);
      const f = pos - k;
      const a = data[k] ?? 0;
      const b = data[k + 1] ?? (this.loop ? (data[Math.floor(ls)] ?? 0) : 0);
      out[i] = a + (b - a) * f;
      pos += ((rate[i] as number) * Math.pow(2, (det[i] as number) / 1200) * bsr) / sr;
    }
    return out;
  }
}

export class StandInContext {
  readonly sampleRate = STAND_IN_RATE;
  currentTime = 0;
  readonly destination = new StandInDestination(this);
  /** Filled by startRendering(): the raw mono render, before any peak guard. */
  rendered: Float32Array | null = null;

  constructor(readonly length: number) {}

  createGain(): StandInGain {
    return new StandInGain(this);
  }
  createOscillator(): StandInOscillator {
    return new StandInOscillator(this);
  }
  createBufferSource(): StandInBufferSource {
    return new StandInBufferSource(this);
  }
  createBiquadFilter(): StandInBiquad {
    return new StandInBiquad(this);
  }
  createDelay(maxDelayTime = 1): StandInDelay {
    return new StandInDelay(this, maxDelayTime);
  }
  createDynamicsCompressor(): StandInCompressor {
    return new StandInCompressor(this);
  }
  createBuffer(channels: number, length: number, sampleRate: number): StandInBuffer {
    return new StandInBuffer(channels, length, sampleRate);
  }
  /** Renders the whole graph into one mono buffer. */
  render(): Float32Array {
    this.rendered = this.destination.render();
    return this.rendered;
  }
  async startRendering(): Promise<StandInBuffer> {
    const data = this.render();
    return new StandInBuffer(1, data.length, this.sampleRate, [data]);
  }
  suspend(): Promise<void> {
    return Promise.resolve();
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }
}
