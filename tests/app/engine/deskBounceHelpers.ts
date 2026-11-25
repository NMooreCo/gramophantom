// Shared test helpers for the desk Bounce tests: a two-channel stand-in context and a 24-bit WAV reader.
import { expect } from "vitest";
import type { BounceDeps, OfflineContextLike } from "../../../src/app/engine/bounce.js";
import { frozenDeps } from "./frozenRun.js";
import {
  STAND_IN_RATE,
  StandInBuffer,
  StandInBufferSource,
  StandInContext,
  StandInGain,
  StandInOscillator,
  StandInParam,
} from "./standInAudio.js";

/** Pan merger and convolver pass through; the right channel is the left at half level, so both channels are real data. */
export class TwoChannelStandIn extends StandInContext {
  constructor(length: number, readonly channels: number) {
    super(length);
  }
  createChannelMerger(): StandInGain {
    return new StandInGain(this);
  }
  createConvolver(): StandInGain {
    return new StandInGain(this);
  }
  override async startRendering(): Promise<StandInBuffer> {
    const left = this.render();
    const data = this.channels === 2 ? [left, left.map((v) => v * 0.5)] : [left];
    return new StandInBuffer(data.length, left.length, this.sampleRate, data);
  }
}

export interface Call {
  length: number;
  channels: number | undefined;
}

export function depsWithCalls(calls: Call[]): BounceDeps {
  return {
    ...frozenDeps(),
    createContext: (length, _rate, channels): OfflineContextLike => {
      calls.push({ length, channels });
      return new TwoChannelStandIn(length, channels ?? 1) as unknown as OfflineContextLike;
    },
  };
}

export interface ParsedWav {
  channels: number;
  rate: number;
  bits: number;
  frames: number;
  samples: Float32Array[];
  info: Record<string, string>;
}

export function parseWav(bytes: Uint8Array): ParsedWav {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number): string => String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);
  expect(tag(0)).toBe("RIFF");
  const out: ParsedWav = { channels: 0, rate: 0, bits: 0, frames: 0, samples: [], info: {} };
  let at = 12;
  while (at + 8 <= bytes.length) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === "fmt ") {
      out.channels = view.getUint16(body + 2, true);
      out.rate = view.getUint32(body + 4, true);
      out.bits = view.getUint16(body + 14, true);
    } else if (id === "data") {
      out.frames = size / (3 * out.channels);
      out.samples = Array.from({ length: out.channels }, () => new Float32Array(out.frames));
      for (let i = 0; i < out.frames; i++) {
        for (let c = 0; c < out.channels; c++) {
          const o = body + (i * out.channels + c) * 3;
          let v = bytes[o]! | (bytes[o + 1]! << 8) | (bytes[o + 2]! << 16);
          if (v >= 0x800000) v -= 0x1000000;
          out.samples[c]![i] = v / 8388607;
        }
      }
    } else if (id === "LIST") {
      let q = body + 4;
      while (q + 8 <= body + size) {
        const sub = tag(q);
        const n = view.getUint32(q + 4, true);
        out.info[sub] = new TextDecoder().decode(bytes.subarray(q + 8, q + 8 + n - 1));
        q += 8 + n + (n % 2);
      }
    }
    at = body + size + (size % 2);
  }
  return out;
}

// ---------------------------------------------------------------------------
// ChannelModelContext (mixing-desk tasks 4.9 and 4.10): a stand-in that models channels properly.
//
// What it models, and how TwoChannelStandIn differs:
//   - every node renders an array of channels, not one mono array;
//   - GainNode applies its gain to each channel; BiquadFilter and DynamicsCompressor pass every channel through
//     (as in standInAudio.ts); DelayNode delays each channel;
//   - mixing at an input follows Web Audio's "max" rule: the node has as many channels as its widest input, and a mono
//     input is up-mixed to every channel (speaker up-mix: copied, not split);
//   - ChannelMergerNode input i becomes output channel i (a stereo input is down-mixed to mono first);
//   - the destination has the context's channel count (explicit mode): mono is copied to both channels, stereo is
//     averaged when the context is mono;
//   - ConvolverNode (normalize = false only) is a linear time-invariant FIR. A mono input (stereo is down-mixed) is
//     convolved with each channel of the impulse buffer, so a stereo buffer gives a stereo output. To keep renders fast the
//     impulse is cut to a 256-tap window that starts at the first non-zero sample (so the pre-delay is kept as a pure
//     delay, and the window is not empty). The cut tail is dropped.
//   - Sources (oscillator, buffer source) are the mono ones from standInAudio.ts.
//
// THE PROPERTIES THAT USE THIS CONTEXT DEPEND ONLY ON LINEARITY. A real convolution is also linear and time invariant;
// this one differs from it in length of impulse only. No property uses the exact reverb tail.
// ---------------------------------------------------------------------------
type Chans = Float32Array[];
interface ChSource {
  renderCh(): Chans;
}
interface MonoSource {
  render(): Float32Array;
}
type AnySource = ChSource | MonoSource;
const chansOf = (n: AnySource): Chans => ("renderCh" in n ? n.renderCh() : [n.render()]);

/** Sums the inputs. The result has `count` channels, or as many as the widest input when `count` is 0. */
function mixChannels(length: number, inputs: Iterable<AnySource>, count = 0): Chans {
  const list = [...inputs].map(chansOf);
  const n = count > 0 ? count : Math.max(1, ...list.map((l) => l.length));
  const out: Chans = Array.from({ length: n }, () => new Float32Array(length));
  for (const chs of list) {
    for (let c = 0; c < n; c++) {
      let src: Float32Array | undefined;
      if (chs.length === n || chs.length > 2) src = chs[c];
      else if (chs.length === 1) src = chs[0]; // mono up-mixed to every channel
      if (src !== undefined) {
        const dst = out[c] as Float32Array;
        for (let i = 0; i < length; i++) dst[i] = (dst[i] as number) + (src[i] as number);
      } else if (chs.length === 2 && n === 1) {
        const dst = out[0] as Float32Array;
        const [a, b] = chs as [Float32Array, Float32Array];
        for (let i = 0; i < length; i++) dst[i] = (dst[i] as number) + ((a[i] as number) + (b[i] as number)) / 2;
      }
    }
  }
  return out;
}

abstract class ChNode implements ChSource, MonoSource {
  /** Public so that a mono source's own connect() can register here. */
  readonly inputs = new Set<AnySource>();
  protected readonly outputs = new Set<ChNode>();
  private readonly paramOutputs = new Set<StandInParam>();
  private cache: Chans | null = null;
  constructor(protected readonly ctx: ChannelModelContext) {}

  connect<T>(dest: T, _output = 0, input = 0): T {
    if (dest instanceof StandInParam) {
      dest.inputs.add(this);
      this.paramOutputs.add(dest);
      return dest;
    }
    const d = dest as unknown as ChNode;
    d.accept(this, input);
    this.outputs.add(d);
    return dest;
  }
  protected accept(src: AnySource, _input: number): void {
    this.inputs.add(src);
  }
  disconnect(): void {
    for (const o of this.outputs) o.forget(this);
    this.outputs.clear();
    for (const p of this.paramOutputs) p.inputs.delete(this);
    this.paramOutputs.clear();
  }
  protected forget(src: AnySource): void {
    this.inputs.delete(src);
  }
  /** Channel 0, for audio-rate parameter modulation. */
  render(): Float32Array {
    return this.renderCh()[0] as Float32Array;
  }
  renderCh(): Chans {
    if (this.cache === null) this.cache = this.process();
    return this.cache;
  }
  protected abstract process(): Chans;
}

class ChGain extends ChNode {
  readonly gain = new StandInParam(1);
  protected process(): Chans {
    const len = this.ctx.length;
    const g = this.gain.values(len, this.ctx.sampleRate);
    return mixChannels(len, this.inputs).map((ch) => {
      for (let i = 0; i < len; i++) ch[i] = (ch[i] as number) * (g[i] as number);
      return ch;
    });
  }
}

class ChPassThrough extends ChNode {
  type = "lowpass";
  readonly frequency = new StandInParam(350);
  readonly Q = new StandInParam(1);
  readonly detune = new StandInParam(0);
  readonly gain = new StandInParam(0);
  readonly threshold = new StandInParam(-24);
  readonly knee = new StandInParam(30);
  readonly ratio = new StandInParam(12);
  readonly attack = new StandInParam(0.003);
  readonly release = new StandInParam(0.25);
  protected process(): Chans {
    return mixChannels(this.ctx.length, this.inputs);
  }
}

class ChDelay extends ChNode {
  readonly delayTime = new StandInParam(0);
  constructor(ctx: ChannelModelContext, readonly maxDelayTime: number) {
    super(ctx);
  }
  protected process(): Chans {
    const sr = this.ctx.sampleRate;
    const len = this.ctx.length;
    const d = this.delayTime.values(len, sr);
    return mixChannels(len, this.inputs).map((input) => {
      const out = new Float32Array(len);
      for (let n = 0; n < len; n++) {
        const pos = n - Math.min(this.maxDelayTime, Math.max(0, d[n] as number)) * sr;
        if (pos < 0) continue;
        const k = Math.floor(pos);
        const f = pos - k;
        const a = input[k] ?? 0;
        const b = input[k + 1] ?? 0;
        out[n] = a + (b - a) * f;
      }
      return out;
    });
  }
}

/** Input i goes to output channel i (down-mixed to mono first). Two outputs. */
class ChMerger extends ChNode {
  private readonly slots = new Map<AnySource, number[]>();
  protected override accept(src: AnySource, input: number): void {
    this.inputs.add(src);
    this.slots.set(src, [...(this.slots.get(src) ?? []), input]);
  }
  protected override forget(src: AnySource): void {
    this.inputs.delete(src);
    this.slots.delete(src);
  }
  protected process(): Chans {
    const len = this.ctx.length;
    const out: Chans = [new Float32Array(len), new Float32Array(len)];
    for (const [src, indexes] of this.slots) {
      const [mono] = mixChannels(len, [src], 1) as [Float32Array];
      for (const idx of indexes) {
        const dst = out[idx];
        if (dst === undefined) continue;
        for (let i = 0; i < len; i++) dst[i] = (dst[i] as number) + (mono[i] as number);
      }
    }
    return out;
  }
}

/** The number of impulse taps kept (per channel), starting at the first non-zero sample. */
export const CONVOLVER_TAPS = 256;

/** Linear, time-invariant FIR on a short window of the impulse buffer. Only `normalize = false` is modelled. */
class ChConvolver extends ChNode {
  buffer: StandInBuffer | null = null;
  normalize = true;
  protected process(): Chans {
    if (this.normalize) throw new Error("ChannelModelContext models ConvolverNode with normalize = false only");
    const len = this.ctx.length;
    const buf = this.buffer;
    const [mono] = mixChannels(len, this.inputs, 1) as [Float32Array];
    if (buf === null) return [new Float32Array(len)];
    let start = buf.length;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const h = buf.getChannelData(c);
      const first = h.findIndex((v) => v !== 0);
      if (first >= 0) start = Math.min(start, first);
    }
    const out: Chans = [];
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const taps = buf.getChannelData(c).subarray(start, Math.min(buf.length, start + CONVOLVER_TAPS));
      // Accumulated in double precision and rounded to Float32 once per output sample (task 4.10), so the FIR adds no
      // rounding of its own per tap: the result is the correctly rounded output of an ideal convolver.
      const y = new Float64Array(len);
      for (let n = 0; n < len; n++) {
        const x = mono[n] as number;
        if (x === 0) continue;
        const top = Math.min(taps.length, len - n - start);
        for (let k = 0; k < top; k++) y[n + start + k] = (y[n + start + k] as number) + x * (taps[k] as number);
      }
      out.push(Float32Array.from(y));
    }
    return out;
  }
}

class ChDestination extends ChNode {
  protected process(): Chans {
    return mixChannels(this.ctx.length, this.inputs, this.ctx.channels);
  }
}

export class ChannelModelContext {
  readonly sampleRate = STAND_IN_RATE;
  currentTime = 0;
  readonly destination: ChDestination;
  constructor(readonly length: number, readonly channels: number) {
    this.destination = new ChDestination(this);
  }
  createGain(): ChGain {
    return new ChGain(this);
  }
  createOscillator(): StandInOscillator {
    return new StandInOscillator(this as unknown as StandInContext);
  }
  createBufferSource(): StandInBufferSource {
    return new StandInBufferSource(this as unknown as StandInContext);
  }
  createBiquadFilter(): ChPassThrough {
    return new ChPassThrough(this);
  }
  createDynamicsCompressor(): ChPassThrough {
    return new ChPassThrough(this);
  }
  createDelay(maxDelayTime = 1): ChDelay {
    return new ChDelay(this, maxDelayTime);
  }
  createChannelMerger(_inputs = 2): ChMerger {
    return new ChMerger(this);
  }
  createConvolver(): ChConvolver {
    return new ChConvolver(this);
  }
  createBuffer(channels: number, length: number, sampleRate: number): StandInBuffer {
    return new StandInBuffer(channels, length, sampleRate);
  }
  suspend(): Promise<void> {
    return Promise.resolve();
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }
  async startRendering(): Promise<StandInBuffer> {
    const data = this.destination.renderCh();
    return new StandInBuffer(data.length, this.length, this.sampleRate, data);
  }
}

/** Bounce dependencies on the channel-model stand-in. The default path asks for one channel, the desk path for `channels`. */
export function channelModelDeps(): BounceDeps {
  return {
    ...frozenDeps(),
    createContext: (length, _rate, channels): OfflineContextLike =>
      new ChannelModelContext(length, channels ?? 1) as unknown as OfflineContextLike,
  };
}
