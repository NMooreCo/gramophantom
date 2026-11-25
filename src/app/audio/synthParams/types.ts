// Shared types for the Spirit synths. Pure: no Web Audio types, no I/O.

export type EngineKind =
  | "sampler"
  | "theremin"
  | "music-box"
  | "parlour-organ"
  | "ether-pad"
  | "upright-bass";

export const ENGINE_KINDS: readonly EngineKind[] = [
  "sampler",
  "theremin",
  "music-box",
  "parlour-organ",
  "ether-pad",
  "upright-bass",
];

/**
 * What a voice needs to sound, as plain numbers. The Engine builds its nodes
 * from this and never computes a frequency or gain itself, so the live path
 * and the offline bounce read the same numbers.
 */
export interface VoiceParams {
  freqs: number[]; // Hz
  gains: number[]; // linear
  times: { attack: number; decay: number; sustain: number; release: number }; // seconds, sustain is a 0..1 level
  extra: Record<string, number>; // engine-specific, finite numbers only
}

/** The inclusive range of one Patch param. `integer` marks whole-number params. */
export interface ParamRange {
  min: number;
  max: number;
  integer?: boolean;
}

export type EngineRanges = Readonly<Record<string, ParamRange>>;
