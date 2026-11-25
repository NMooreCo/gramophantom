// The pure voice plan of a Pad hit, and the voice book that caps voices and handles choke groups
// (the-program R2.12, R3.5 to R3.10, R3.15). No Web Audio: the Engine builds nodes from these numbers.
import { FLUTTER_HZ, WOW_HZ, warbleDepthCents } from "./synthParams/sampler.js";
import type { ChokeGroup, PadMode, PadSettings, PadSlice } from "./padBank.js";
import { PAD_RANGES } from "./padBank.js";

export const MAX_PAD_VOICES = 16;
/** Shortest ramp used to release a voice that is choked, stolen or stopped. */
export const CHOKE_RELEASE_S = 0.01;
export const MAX_LOOP_CROSSFADE_S = 0.01;

export interface PadVoicePlan {
  playbackRate: number;
  gain: number;
  attackS: number;
  releaseS: number;
  cutoffHz: number;
  warble: { depthCents: number; wowHz: number; flutterHz: number } | null;
  mode: PadMode;
  reverse: boolean;
  loop: { crossfadeS: number } | null;
  offsetS: number;
  durationS: number;
  choke: ChokeGroup;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
}

export function padVoicePlan(slice: PadSlice, s: PadSettings): PadVoicePlan {
  const pitch = Math.round(clamp(s.pitch, PAD_RANGES.pitch.min, PAD_RANGES.pitch.max));
  const gainDb = clamp(s.gainDb, PAD_RANGES.gainDb.min, PAD_RANGES.gainDb.max);
  const durationS = Math.max(0, slice.end - slice.start);
  const attackS = Math.max(0.003, clamp(s.attackMs, PAD_RANGES.attackMs.min, PAD_RANGES.attackMs.max) / 1000);
  const releaseS = Math.max(0.01, clamp(s.releaseMs, PAD_RANGES.releaseMs.min, PAD_RANGES.releaseMs.max) / 1000);
  const depth = warbleDepthCents(clamp(s.warblePct, 0, 100));
  return {
    playbackRate: 2 ** (pitch / 12),
    gain: 10 ** (gainDb / 20),
    attackS,
    releaseS,
    cutoffHz: clamp(s.cutoffHz, PAD_RANGES.cutoffHz.min, PAD_RANGES.cutoffHz.max),
    // Exactly 0 % adds no pitch change and builds no warble at all (R3.5).
    warble: s.warblePct > 0 ? { depthCents: depth, wowHz: WOW_HZ, flutterHz: FLUTTER_HZ } : null,
    mode: s.mode,
    reverse: s.reverse,
    loop: s.mode === "loop" ? { crossfadeS: Math.min(MAX_LOOP_CROSSFADE_S, durationS / 4) } : null,
    offsetS: slice.start,
    durationS,
    choke: s.choke,
  };
}

/** Gain envelope of a one-shot voice, in seconds from its start, on the context clock. */
export function oneShotEnvelope(plan: PadVoicePlan): { t: number; v: number }[] {
  const playS = plan.durationS / plan.playbackRate;
  const attack = Math.min(plan.attackS, playS / 2);
  const release = Math.min(plan.releaseS, Math.max(0, playS - attack));
  return [
    { t: 0, v: 0 },
    { t: attack, v: plan.gain },
    { t: Math.max(attack, playS - release), v: plan.gain },
    { t: playS, v: 0 },
  ];
}

/**
 * Bakes an equal-power crossfade of `n` samples into the end of a loop buffer: the last n samples
 * fade out while the first n fade in, so the jump from end to start is continuous. Returns a copy.
 */
export function loopCrossfade(samples: Float32Array, n: number): Float32Array {
  const out = new Float32Array(samples);
  const k = Math.min(Math.floor(n), Math.floor(samples.length / 2));
  if (k < 1) return out;
  const tail = samples.length - k;
  for (let i = 0; i < k; i++) {
    const x = (i + 0.5) / k;
    const a = Math.cos((x * Math.PI) / 2);
    const b = Math.sin((x * Math.PI) / 2);
    out[tail + i] = (samples[tail + i] as number) * a + (samples[i] as number) * b;
  }
  return out;
}

/** A reversed copy. */
export function reversed(samples: Float32Array): Float32Array {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[samples.length - 1 - i] as number;
  return out;
}

// ---------------------------------------------------------------------------
// Voice book

export interface SoundingVoice {
  id: number;
  choke: ChokeGroup;
  startedAt: number;
}
export interface VoiceBook {
  readonly sounding: readonly SoundingVoice[];
}
export interface Release {
  id: number;
  at: number;
  rampS: number;
  why: "choke" | "steal";
}

export const EMPTY_BOOK: VoiceBook = { sounding: [] };

/**
 * A new voice starts. Every sounding voice of the same choke group is released at `at` with a
 * 10 ms ramp; then, if more than 16 would sound, the oldest are released.
 */
export function hit(book: VoiceBook, v: SoundingVoice): { book: VoiceBook; release: Release[] } {
  const release: Release[] = [];
  let kept: SoundingVoice[] = [];
  for (const s of book.sounding) {
    if (v.choke !== null && s.choke === v.choke) release.push({ id: s.id, at: v.startedAt, rampS: CHOKE_RELEASE_S, why: "choke" });
    else kept.push(s);
  }
  kept.push(v);
  kept.sort((a, b) => a.startedAt - b.startedAt || a.id - b.id);
  while (kept.length > MAX_PAD_VOICES) {
    const old = kept.shift() as SoundingVoice;
    release.push({ id: old.id, at: v.startedAt, rampS: CHOKE_RELEASE_S, why: "steal" });
  }
  return { book: { sounding: kept }, release };
}

export function release(book: VoiceBook, id: number): VoiceBook {
  return { sounding: book.sounding.filter((s) => s.id !== id) };
}
