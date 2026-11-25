// The nodes of a Riser and a Tape stop (the-program R20), built from the pure TransitionEffect data
// on a BaseAudioContext, so the live table and the bounce use the same code.
import { BAND_HIGHPASS, EFFECT_FADE_S, TAPE_CROSSFADE_S, noiseSamples, reversedBandSamples, tapeStopDelayCurve } from "../audio/transitions.js";
import type { TransitionEffect } from "../audio/transitions.js";

type Riser = Extract<TransitionEffect, { kind: "riser" }>;
type TapeStop = Extract<TransitionEffect, { kind: "tape-stop" }>;

/** The riser's peak: RISER_LEVEL_DB below the loudest Track's peak (or below full scale with no Track). */
export function riserPeak(effect: Riser, loudestPeak: number): number {
  const ref = Number.isFinite(loudestPeak) && loudestPeak > 0 ? Math.min(1, loudestPeak) : 1;
  return ref * 10 ** (effect.levelDb / 20);
}

/**
 * A swell from silence to its peak over the last Bar, ending with a ramp to silence at the boundary.
 * With a band stem (`effect.band` and `bandBuffer`) it is the stem read backwards through a rising high-pass;
 * otherwise it is seeded noise through a rising low-pass. `origin` maps effect times to the context clock.
 */
export function playRiser(
  ctx: BaseAudioContext,
  dest: AudioNode,
  effect: Riser,
  origin: number,
  loudestPeak: number,
  bandBuffer: AudioBuffer | null = null,
): void {
  const at = origin + effect.startSeconds;
  const len = effect.endSeconds - effect.startSeconds;
  if (!(len > 0)) return;
  const swell = effect.band !== null && bandBuffer !== null ? bandSwell(ctx, effect.band, bandBuffer, len) : null;
  const rate = ctx.sampleRate;
  const buf = swell ?? ctx.createBuffer(1, Math.max(1, Math.ceil(len * rate)), rate);
  if (swell === null) buf.copyToChannel(noiseSamples(effect.seed, buf.length) as Float32Array<ArrayBuffer>, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const lp = ctx.createBiquadFilter();
  const [c0, c1] = [effect.cutoff[0], effect.cutoff[effect.cutoff.length - 1]];
  if (swell !== null) {
    lp.type = "highpass";
    lp.frequency.setValueAtTime(BAND_HIGHPASS.from, at);
    lp.frequency.exponentialRampToValueAtTime(BAND_HIGHPASS.to, at + len);
  } else {
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(c0?.v ?? 300, at);
    lp.frequency.exponentialRampToValueAtTime(c1?.v ?? 9000, at + len);
  }
  const g = ctx.createGain();
  const peak = riserPeak(effect, loudestPeak);
  g.gain.setValueAtTime(0, at);
  // A quadratic-feeling swell: slow at first, then the last Bar opens up, and a fade to 0 at the line.
  g.gain.linearRampToValueAtTime(peak * 0.25, at + len * 0.6);
  g.gain.linearRampToValueAtTime(peak, at + Math.max(len * 0.6, len - EFFECT_FADE_S));
  g.gain.linearRampToValueAtTime(0, at + len);
  src.connect(lp);
  lp.connect(g);
  g.connect(dest);
  src.start(at);
  src.stop(at + len + 0.001);
  src.onended = () => {
    src.disconnect();
    lp.disconnect();
    g.disconnect();
  };
}

/** The reversed band samples as a mono buffer, or null when the stem is empty (the caller then plays noise). */
function bandSwell(ctx: BaseAudioContext, band: NonNullable<Riser["band"]>, stem: AudioBuffer, len: number): AudioBuffer | null {
  if (stem.length === 0 || !(stem.sampleRate > 0)) return null;
  const channels: Float32Array[] = [];
  for (let c = 0; c < stem.numberOfChannels; c++) channels.push(stem.getChannelData(c));
  const samples = reversedBandSamples(channels, stem.sampleRate, band, len);
  if (samples.length === 0) return null;
  const buf = ctx.createBuffer(1, samples.length, stem.sampleRate);
  buf.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
  return buf;
}

export interface TapeStage {
  input: AudioNode;
  output: AudioNode;
  /** Schedules one tape stop: pitch and tempo fall together over the effect, and the next Section starts dry, on time. */
  schedule(effect: TapeStop, origin: number): void;
}

/**
 * A dry path in parallel with a wet path through a DelayNode. While idle the wet gain is 0, so the
 * output equals the input. A tape stop crossfades to the wet path (its delay is 0 at that moment),
 * grows the delay so the output plays at a falling rate, fades the wet path out by the end of the
 * beat, and brings the dry path back at the boundary.
 */
export function createTapeStage(ctx: BaseAudioContext): TapeStage {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const delay = ctx.createDelay(1.5);
  dry.gain.value = 1;
  wet.gain.value = 0;
  delay.delayTime.value = 0;
  input.connect(dry);
  dry.connect(output);
  input.connect(delay);
  delay.connect(wet);
  wet.connect(output);
  return {
    input,
    output,
    schedule(effect, origin) {
      const at = origin + effect.startSeconds;
      const len = effect.endSeconds - effect.startSeconds;
      if (!(len > 0.05)) return;
      const end = at + len;
      delay.delayTime.setValueAtTime(0, at);
      delay.delayTime.setValueCurveAtTime(tapeStopDelayCurve(len), at, len);
      delay.delayTime.setValueAtTime(0, end + 0.001);
      dry.gain.setValueAtTime(1, at);
      dry.gain.linearRampToValueAtTime(0, at + TAPE_CROSSFADE_S);
      dry.gain.setValueAtTime(0, end);
      dry.gain.linearRampToValueAtTime(1, end + TAPE_CROSSFADE_S);
      wet.gain.setValueAtTime(0, at);
      wet.gain.linearRampToValueAtTime(1, at + TAPE_CROSSFADE_S);
      wet.gain.setValueAtTime(1, end - EFFECT_FADE_S);
      wet.gain.linearRampToValueAtTime(0, end);
    },
  };
}

/** The largest absolute sample of any buffer: the "loudest Track" a riser is measured against. */
export function loudestPeak(buffers: Iterable<AudioBuffer>): number {
  let peak = 0;
  for (const b of buffers) {
    const d = b.getChannelData(0);
    const stride = Math.max(1, Math.floor(d.length / 100000));
    for (let i = 0; i < d.length; i += stride) {
      const v = Math.abs(d[i] ?? 0);
      if (v > peak) peak = v;
    }
  }
  return peak;
}
