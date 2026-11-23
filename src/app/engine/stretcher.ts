// Stem voices and the offline slice renderer. Part of the lazy séance-table chunk.
// The Signalsmith wrapper, BufferVoice, StretchVoice and the chop-pad pre-render live here. The
// table drives voices only through the `Voice` interface, so a Track whose stretch fails can fall
// back to a BufferVoice without the table caring which one it holds.
// Pure helpers (position maths, slice cutting) are exported separately so tests need no audio.

import type { StretchNode } from "signalsmith-stretch";
import { frameRanges, type Slice } from "../audio/chop.js";

/** What the table drives. Times are AudioContext seconds; offsets and positions are source seconds. */
export interface Voice {
  /** Start playing the source from `offset` (default 0) at context time `at`. Restarts if playing. */
  start(at: number, offset?: number): void;
  /** Stop at context time `at` (default now). */
  stop(at?: number): void;
  /** Change the stretch rate. A BufferVoice plays at its own speed and ignores this. */
  setRate(rate: number, at?: number): void;
  /** Current source position in seconds. Holds its last value when stopped. */
  position(): number;
  connect(dest: AudioNode): void;
  dispose(): void;
  /** Seconds between a scheduled start and the first sound. Only stretch voices have one. */
  latency?(): Promise<number>;
}

/** Thrown when a stretch voice cannot be built: module load, worklet start or addBuffers failed. */
export class StretchFailure extends Error {
  readonly cause: unknown;
  constructor(cause: unknown) {
    super("The stretch failed.");
    this.name = "StretchFailure";
    this.cause = cause;
  }
}

// ---------------------------------------------------------------------------
// Pure helpers

/** A rate this close to 1 is treated as 1: slices are copied rather than stretched. */
export const RATE_EPSILON = 1e-3;

export function isUnitRate(rate: number): boolean {
  return Math.abs(rate - 1) < RATE_EPSILON;
}

/** Seconds into the source for a voice that has played since `startedAt` at a steady `rate`. */
export function elapsedPosition(
  offset: number,
  startedAt: number,
  now: number,
  rate: number,
  duration: number,
): number {
  const played = Math.max(0, now - startedAt) * rate;
  return Math.min(duration, Math.max(0, offset + played));
}

/**
 * Cuts each range out of per-channel samples. Ranges are clamped to the data, so a range that
 * runs past the end yields a shorter (possibly empty) slice instead of throwing.
 * Returns slices[sliceIndex][channel].
 */
export function cutSlices(
  channels: readonly Float32Array[],
  ranges: readonly { startFrame: number; endFrame: number }[],
): Float32Array[][] {
  const total = channels[0]?.length ?? 0;
  return ranges.map(({ startFrame, endFrame }) => {
    const a = Math.min(total, Math.max(0, startFrame));
    const b = Math.min(total, Math.max(a, endFrame));
    return channels.map((ch) => ch.slice(a, b));
  });
}

/** Output length in frames of a phrase stretched by `rate`: the last slice's end frame. */
export function renderedFrames(ranges: readonly { endFrame: number }[]): number {
  return ranges.reduce((m, r) => Math.max(m, r.endFrame), 0);
}

/**
 * The rate-1 path: copy each slice straight out of the source channels.
 * `frameRanges` is relative to the phrase start, so shift it by the phrase's start frame.
 */
export function copySlices(
  channels: readonly Float32Array[],
  slices: readonly Slice[],
  phraseStart: number,
  sampleRate: number,
): Float32Array[][] {
  const base = Math.round(phraseStart * sampleRate);
  const ranges = frameRanges(slices, phraseStart, 1, sampleRate).map((r) => ({
    startFrame: r.startFrame + base,
    endFrame: r.endFrame + base,
  }));
  return cutSlices(channels, ranges);
}

// ---------------------------------------------------------------------------
// Signalsmith wrapper

type StretchFactory = (context: BaseAudioContext, options?: AudioWorkletNodeOptions) => Promise<StretchNode>;

let factoryPromise: Promise<StretchFactory> | null = null;

/** Loads the package once. A failed load is not cached, so a later attempt can try again. */
export function loadStretchFactory(): Promise<StretchFactory> {
  if (factoryPromise === null) {
    factoryPromise = import("signalsmith-stretch").then((m) => m.default as StretchFactory);
    factoryPromise.catch(() => {
      factoryPromise = null;
    });
  }
  return factoryPromise;
}

/**
 * Options for the worklet node. It must keep one input, even though nothing is ever connected to
 * it: with `numberOfInputs: 0` the browser passes `inputs[0]` as undefined, and the worklet's
 * process() reads `inputs.length` while inactive, which threw "Cannot read properties of
 * undefined (reading 'length')" on every render quantum.
 */
export function stretchNodeOptions(channelCount: number): AudioWorkletNodeOptions {
  return { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [channelCount] };
}

/** Builds a node on `ctx` (real or offline) and loads `channels` into it. Throws StretchFailure. */
export async function createStretchNode(ctx: BaseAudioContext, channels: Float32Array[]): Promise<StretchNode> {
  let node: StretchNode | null = null;
  try {
    const factory = await loadStretchFactory();
    node = await factory(ctx, stretchNodeOptions(channels.length));
    await node.addBuffers(channels);
    return node;
  } catch (e) {
    try {
      node?.disconnect();
    } catch {
      /* already gone */
    }
    throw new StretchFailure(e);
  }
}

// ---------------------------------------------------------------------------
// Voices

/** Plain AudioBufferSourceNode playback at the stem's own speed. */
export class BufferVoice implements Voice {
  private readonly out: GainNode;
  private source: AudioBufferSourceNode | null = null;
  private offset = 0;
  private startedAt = 0;
  private playing = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly buffer: AudioBuffer,
  ) {
    this.out = ctx.createGain();
  }

  start(at: number, offset = 0): void {
    // The old source runs until `at`, so a loop restart has no gap: stop it there, not now.
    this.halt(Math.max(at, this.ctx.currentTime));
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.connect(this.out);
    const o = Math.min(this.buffer.duration, Math.max(0, offset));
    src.onended = () => {
      if (this.source === src) {
        this.offset = this.buffer.duration;
        this.playing = false;
        this.source = null;
      }
    };
    src.start(at, o);
    this.source = src;
    this.offset = o;
    this.startedAt = at;
    this.playing = true;
  }

  stop(at?: number): void {
    const when = at ?? this.ctx.currentTime;
    this.offset = this.position();
    this.halt(when);
    this.playing = false;
  }

  setRate(): void {
    /* plays at its own speed */
  }

  position(): number {
    if (!this.playing) return this.offset;
    return elapsedPosition(this.offset, this.startedAt, this.ctx.currentTime, 1, this.buffer.duration);
  }

  connect(dest: AudioNode): void {
    this.out.connect(dest);
  }

  dispose(): void {
    this.halt(this.ctx.currentTime);
    this.playing = false;
    this.out.disconnect();
  }

  private halt(when: number): void {
    const src = this.source;
    if (src === null) return;
    this.source = null;
    src.onended = null;
    try {
      src.stop(when);
    } catch {
      /* never started or already stopped */
    }
    if (when > this.ctx.currentTime) {
      // Still sounding until `when`: disconnect only once it has ended.
      src.onended = () => src.disconnect();
    } else {
      src.disconnect();
    }
  }
}

/** Lead before a rate change takes effect, matching the design's `now + 0.02`. */
export const RATE_CHANGE_LEAD = 0.02;

/** A Signalsmith node playing a Track at `rate`, keeping pitch. */
export class StretchVoice implements Voice {
  private rate: number;
  private playing = false;
  private lastPosition = 0;

  private constructor(
    private readonly ctx: BaseAudioContext,
    private readonly node: StretchNode,
    rate: number,
  ) {
    this.rate = rate;
  }

  /** Builds the node and loads the channels. Rejects with StretchFailure; the caller falls back. */
  static async create(ctx: BaseAudioContext, channels: Float32Array[], rate: number): Promise<StretchVoice> {
    const node = await createStretchNode(ctx, channels);
    try {
      // The node starts inactive; make sure nothing plays until start().
      await node.stop();
    } catch (e) {
      node.disconnect();
      throw new StretchFailure(e);
    }
    return new StretchVoice(ctx, node, rate);
  }

  start(at: number, offset = 0): void {
    this.playing = true;
    this.lastPosition = offset;
    void this.node
      .schedule({ output: at, input: offset, rate: this.rate, active: true })
      .catch(() => {
        this.playing = false;
      });
  }

  stop(at?: number): void {
    this.lastPosition = this.position();
    this.playing = false;
    void this.node.stop(at ?? this.ctx.currentTime).catch(() => undefined);
  }

  setRate(rate: number, at?: number): void {
    this.rate = rate;
    if (!this.playing) return;
    // No `input`: the node continues from its current position at the new rate.
    void this.node
      .schedule({ output: at ?? this.ctx.currentTime + RATE_CHANGE_LEAD, rate })
      .catch(() => undefined);
  }

  position(): number {
    if (this.playing) this.lastPosition = this.node.inputTime;
    return this.lastPosition;
  }

  connect(dest: AudioNode): void {
    this.node.connect(dest);
  }

  async latency(): Promise<number> {
    try {
      const s = await this.node.latency();
      return Number.isFinite(s) && s > 0 ? s : 0;
    } catch {
      return 0;
    }
  }

  dispose(): void {
    this.playing = false;
    void this.node.stop().catch(() => undefined);
    this.node.disconnect();
  }
}

// ---------------------------------------------------------------------------
// Offline slice renderer

export interface RenderSlicesInput {
  /** Per-channel samples of the whole stem. Not modified. */
  channels: readonly Float32Array[];
  sampleRate: number;
  slices: readonly Slice[];
  phraseStart: number;
  phraseEnd: number;
  rate: number;
}

export interface RenderedSlices {
  sampleRate: number;
  /** slices[sliceIndex][channel] */
  data: Float32Array[][];
}

/**
 * Renders the 8 slice buffers for the pads. At rate about 1 the slices are copied from the source.
 * Otherwise only the phrase window goes through a Signalsmith node in an OfflineAudioContext at
 * `rate`, and the result is cut at `frameRanges`. Rejects with StretchFailure if the node fails.
 */
export async function renderSliceData(input: RenderSlicesInput): Promise<RenderedSlices> {
  const { channels, sampleRate, slices, phraseStart, phraseEnd, rate } = input;
  if (isUnitRate(rate)) {
    return { sampleRate, data: copySlices(channels, slices, phraseStart, sampleRate) };
  }
  const ranges = frameRanges(slices, phraseStart, rate, sampleRate);
  const length = Math.max(1, renderedFrames(ranges));
  const from = Math.max(0, Math.round(phraseStart * sampleRate));
  const to = Math.max(from, Math.round(phraseEnd * sampleRate));
  const window = channels.map((ch) => ch.slice(from, to));
  const off = new OfflineAudioContext(window.length, length, sampleRate);
  const node = await createStretchNode(off, window);
  try {
    node.connect(off.destination);
    await node.schedule({ output: 0, input: 0, rate, active: true });
    const rendered = await off.startRendering();
    const out: Float32Array[] = [];
    for (let c = 0; c < rendered.numberOfChannels; c++) out.push(rendered.getChannelData(c));
    return { sampleRate, data: cutSlices(out, ranges) };
  } catch (e) {
    throw e instanceof StretchFailure ? e : new StretchFailure(e);
  }
}

/** Wraps rendered slice data in AudioBuffers on `ctx`. Empty slices become 1 silent frame. */
export function toAudioBuffers(ctx: BaseAudioContext, rendered: RenderedSlices): AudioBuffer[] {
  return rendered.data.map((chs) => {
    const channelCount = Math.max(1, chs.length);
    const length = Math.max(1, chs[0]?.length ?? 0);
    const buf = ctx.createBuffer(channelCount, length, rendered.sampleRate);
    chs.forEach((ch, c) => buf.copyToChannel(ch as Float32Array<ArrayBuffer>, c));
    return buf;
  });
}

/** Renders the pad slices and returns them as AudioBuffers on `ctx`. */
export async function renderSlices(ctx: BaseAudioContext, input: RenderSlicesInput): Promise<AudioBuffer[]> {
  return toAudioBuffers(ctx, await renderSliceData(input));
}
