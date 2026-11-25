// Pad voices from a pure PadVoicePlan (the-program R3.5 to R3.10, R3.15). BaseAudioContext only, so
// the live table and the offline bounce build the same nodes from the same numbers.
import { loopCrossfade, reversed } from "../audio/padVoice.js";
import type { PadVoicePlan } from "../audio/padVoice.js";
import { WOW_MAX_CENTS, FLUTTER_MAX_CENTS } from "../audio/synthParams/sampler.js";

/** Below this cutoff a low-pass filter is built; at the top of the range the Pad is unfiltered. */
export const FILTER_BYPASS_HZ = 18000;

export interface PadVoiceHandle {
  /** Releases the voice from `at` with a ramp of `rampS` seconds (the plan's release when omitted). */
  release(at: number, rampS?: number): void;
  /** When the voice will be silent if nothing releases it (Infinity for a held loop). */
  readonly endsAt: number;
  onEnded(cb: () => void): void;
}

/** Cuts [start, end) seconds of `stem` into a new buffer (all channels). */
export function cutSlice(ctx: BaseAudioContext, stem: AudioBuffer, start: number, end: number): AudioBuffer {
  const from = Math.max(0, Math.min(stem.length - 1, Math.round(start * stem.sampleRate)));
  const to = Math.max(from + 1, Math.min(stem.length, Math.round(end * stem.sampleRate)));
  const out = ctx.createBuffer(stem.numberOfChannels, to - from, stem.sampleRate);
  for (let c = 0; c < stem.numberOfChannels; c++) {
    out.copyToChannel(stem.getChannelData(c).slice(from, to) as Float32Array<ArrayBuffer>, c);
  }
  return out;
}

/** The buffer a voice plays: reversed and with its loop crossfade baked in, as the plan says. */
export function voiceBuffer(ctx: BaseAudioContext, slice: AudioBuffer, plan: PadVoicePlan): AudioBuffer {
  if (!plan.reverse && plan.loop === null) return slice;
  const out = ctx.createBuffer(slice.numberOfChannels, slice.length, slice.sampleRate);
  const fade = plan.loop === null ? 0 : Math.round(plan.loop.crossfadeS * slice.sampleRate);
  for (let c = 0; c < slice.numberOfChannels; c++) {
    let data: Float32Array = slice.getChannelData(c);
    if (plan.reverse) data = reversed(data);
    if (fade > 0) data = loopCrossfade(data, fade);
    out.copyToChannel(data as Float32Array<ArrayBuffer>, c);
  }
  return out;
}

/** Starts one Pad voice at `at`. `buffer` comes from voiceBuffer. */
export function startPadVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  buffer: AudioBuffer,
  plan: PadVoicePlan,
  at: number,
): PadVoiceHandle {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.setValueAtTime(plan.playbackRate, at);
  const playS = buffer.duration / plan.playbackRate;
  let loopStartS = 0;
  if (plan.loop !== null) {
    loopStartS = Math.min(buffer.duration / 2, plan.loop.crossfadeS);
    src.loop = true;
    src.loopStart = loopStartS;
    src.loopEnd = buffer.duration;
  }
  const g = ctx.createGain();
  const attack = Math.min(plan.attackS, playS / 2);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(plan.gain, at + attack);
  let endsAt = Number.POSITIVE_INFINITY;
  if (plan.loop === null) {
    // One-shot and hold: the slice's own end always closes with the release ramp, so it never clicks.
    const release = Math.min(plan.releaseS, Math.max(0, playS - attack));
    g.gain.setValueAtTime(plan.gain, Math.max(at + attack, at + playS - release));
    g.gain.linearRampToValueAtTime(0, at + playS);
    endsAt = at + playS;
  }
  let node: AudioNode = src;
  const extra: AudioNode[] = [];
  if (plan.cutoffHz < FILTER_BYPASS_HZ) {
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(plan.cutoffHz, at);
    node.connect(f);
    node = f;
    extra.push(f);
  }
  node.connect(g);
  g.connect(dest);
  const oscs: OscillatorNode[] = [];
  if (plan.warble !== null) {
    const total = WOW_MAX_CENTS + FLUTTER_MAX_CENTS;
    const parts: [number, number][] = [
      [plan.warble.wowHz, (plan.warble.depthCents * WOW_MAX_CENTS) / total],
      [plan.warble.flutterHz, (plan.warble.depthCents * FLUTTER_MAX_CENTS) / total],
    ];
    for (const [hz, cents] of parts) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(hz, at);
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(cents, at);
      o.connect(depth);
      depth.connect(src.detune);
      o.start(at);
      oscs.push(o);
      extra.push(depth);
    }
  }
  src.start(at, 0);
  if (Number.isFinite(endsAt)) src.stop(endsAt + 0.001);
  for (const o of oscs) if (Number.isFinite(endsAt)) o.stop(endsAt + 0.001);
  const ended: (() => void)[] = [];
  src.onended = () => {
    for (const o of oscs) {
      try {
        o.stop();
      } catch {
        /* already stopped */
      }
    }
    src.disconnect();
    g.disconnect();
    for (const n of extra) n.disconnect();
    for (const cb of ended) cb();
  };
  let released = false;
  return {
    get endsAt() {
      return endsAt;
    },
    release(t, rampS) {
      if (released) return;
      released = true;
      const ramp = Math.max(0.01, rampS ?? plan.releaseS);
      const from = Math.max(t, at);
      if (from >= endsAt) return;
      // Hold the value the envelope has reached, so a release in the attack never jumps.
      const p = g.gain as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
      if (typeof p.cancelAndHoldAtTime === "function") p.cancelAndHoldAtTime(from);
      else g.gain.cancelScheduledValues(from);
      g.gain.setTargetAtTime(0, from, ramp / 3);
      const stopAt = Math.min(endsAt, from + ramp * 2);
      endsAt = stopAt;
      try {
        src.stop(stopAt + 0.001);
      } catch {
        /* already stopped */
      }
    },
    onEnded(cb) {
      ended.push(cb);
    },
  };
}
