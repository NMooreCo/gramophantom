// Sampler parameter functions (Requirement 4). Pure: no Web Audio, no clock, no I/O.
// Tune-to-record is applied by paramsFor in index.ts, never here.

import type { RecordKey } from "../recordKey.js";
import type { VoiceParams } from "./types.js";

/** The note at which the sampled phrase plays back at its own pitch (C4). */
export const SAMPLER_ROOT_NOTE = 60;

/** Warble limits (R4.7): wow at most 1 Hz, flutter at most 8 Hz, 40 cents combined at 100 %. */
export const WOW_HZ = 0.5;
export const FLUTTER_HZ = 6;
export const WOW_MAX_CENTS = 25;
export const FLUTTER_MAX_CENTS = 15;

export interface Envelope {
  attack: number;
  decay: number;
  sustain: number; // 0..1 level
  release: number;
}

/** Sampler root note (R4.3): the Record_Key's tonic in octave 4 (60 + tonic), else C4. */
export function samplerRoot(key: RecordKey | null): number {
  return SAMPLER_ROOT_NOTE + (key?.tonic ?? 0);
}

/** Playback-rate ratio for a MIDI note: 2^((note - root) / 12). */
export function pitchRatio(note: number, root: number = SAMPLER_ROOT_NOTE): number {
  return Math.pow(2, (note - root) / 12);
}

/** Envelope in seconds from a Patch's millisecond and percent fields. */
export function envelopeOf(attackMs: number, decayMs: number, sustainPct: number, releaseMs: number): Envelope {
  return {
    attack: attackMs / 1000,
    decay: decayMs / 1000,
    sustain: sustainPct / 100,
    release: releaseMs / 1000,
  };
}

/**
 * ADSR level (0..1) at `t` seconds after note-on, with the key held for
 * `heldFor` seconds (Infinity = never released). Linear segments.
 */
export function envelopeLevel(env: Envelope, t: number, heldFor: number = Number.POSITIVE_INFINITY): number {
  if (!(t >= 0)) return 0;
  const held = (u: number): number => {
    if (u < env.attack) return env.attack > 0 ? u / env.attack : 1;
    const d = u - env.attack;
    if (d < env.decay) return 1 + (env.sustain - 1) * (env.decay > 0 ? d / env.decay : 1);
    return env.sustain;
  };
  if (t <= heldFor) return held(t);
  const from = held(heldFor);
  const r = t - heldFor;
  if (r >= env.release) return 0;
  return from * (1 - (env.release > 0 ? r / env.release : 1));
}

/** Largest combined warble swing, in cents, for a warble percentage (0 is flat). */
export function warbleDepthCents(warblePct: number): number {
  const p = Math.min(100, Math.max(0, warblePct)) / 100;
  return p * (WOW_MAX_CENTS + FLUTTER_MAX_CENTS);
}

/** Warble pitch offset in cents at `t` seconds: slow wow plus faster flutter. 0 % is exactly flat. */
export function warbleCents(warblePct: number, t: number): number {
  const p = Math.min(100, Math.max(0, warblePct)) / 100;
  if (p === 0) return 0;
  const wow = WOW_MAX_CENTS * Math.sin(2 * Math.PI * WOW_HZ * t);
  const flutter = FLUTTER_MAX_CENTS * Math.sin(2 * Math.PI * FLUTTER_HZ * t);
  return p * (wow + flutter);
}

/** VoiceParams for the Sampler. `freqs[0]` is the playback-rate ratio. */
export function samplerParams(
  params: Readonly<Record<string, number>>,
  note: number,
  root: number = SAMPLER_ROOT_NOTE,
): VoiceParams {
  const p = (k: string): number => params[k] as number;
  const env = envelopeOf(p("attackMs"), p("decayMs"), p("sustainPct"), p("releaseMs"));
  return {
    freqs: [pitchRatio(note, root)],
    gains: [1],
    times: { attack: env.attack, decay: env.decay, sustain: env.sustain, release: env.release },
    extra: {
      source: p("source"),
      cutoffHz: p("cutoffHz"),
      resonanceDb: p("resonanceDb"),
      startSec: p("startSec"),
      endSec: p("endSec"),
      loop: p("loop"),
      glideSec: p("glideMs") / 1000,
      warblePct: p("warblePct"),
      warbleDepthCents: warbleDepthCents(p("warblePct")),
      wowHz: WOW_HZ,
      flutterHz: FLUTTER_HZ,
      wowCents: (WOW_MAX_CENTS * p("warblePct")) / 100,
      flutterCents: (FLUTTER_MAX_CENTS * p("warblePct")) / 100,
    },
  };
}
