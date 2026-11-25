// The required params of every Engine_Kind and the inclusive range of each
// (Requirements 4 and 5). A Patch is valid only when its `params` hold exactly
// these keys, each a finite number inside its range.
//
// Encodings: every value is a number.
//   - Booleans are 0 (off) or 1 (on).
//   - Times are in the unit named by the key suffix (Ms = milliseconds, Sec = seconds).
//   - Percentages are 0..100 (Pct). Cents are in cents. Frequencies in Hz.
//   - `source` (Sampler) is a code: 0 = the whole Phrase_Selection, 1..8 = Pad slice 1..8.
//   - `startSec` / `endSec` (Sampler) are seconds from the start of the source. The
//     static range is wide (0..3600) because the source length is only known at play time;
//     the pair must also be at least 10 ms apart (checked in patchSchema).
//   - `tuneToRecord` is on (1) by default in every engine.

import type { EngineKind, EngineRanges } from "./types.js";

const TUNE = { min: 0, max: 1, integer: true } as const;

export const SAMPLER_RANGES: EngineRanges = {
  source: { min: 0, max: 8, integer: true },
  attackMs: { min: 3, max: 2000 },
  decayMs: { min: 10, max: 2000 },
  sustainPct: { min: 0, max: 100 },
  releaseMs: { min: 10, max: 4000 },
  cutoffHz: { min: 100, max: 18000 },
  resonanceDb: { min: 0, max: 20 },
  startSec: { min: 0, max: 3600 },
  endSec: { min: 0, max: 3600 },
  loop: { min: 0, max: 1, integer: true },
  glideMs: { min: 0, max: 1000 },
  warblePct: { min: 0, max: 100 },
  tuneToRecord: TUNE,
};

export const THEREMIN_RANGES: EngineRanges = {
  vibratoRateHz: { min: 0.5, max: 10 },
  vibratoDepthCents: { min: 0, max: 100 },
  portamentoMs: { min: 0, max: 1000 },
  tuneToRecord: TUNE,
};

export const MUSIC_BOX_RANGES: EngineRanges = {
  fmRatio: { min: 0.5, max: 8 },
  fmDepthPct: { min: 0, max: 100 },
  decayMs: { min: 100, max: 4000 },
  tuneToRecord: TUNE,
};

const DRAWBAR = { min: 0, max: 8, integer: true } as const;

export const PARLOUR_ORGAN_RANGES: EngineRanges = {
  drawbar1: DRAWBAR,
  drawbar2: DRAWBAR,
  drawbar3: DRAWBAR,
  drawbar4: DRAWBAR,
  drawbar5: DRAWBAR,
  drawbar6: DRAWBAR,
  drawbar7: DRAWBAR,
  drawbar8: DRAWBAR,
  drawbar9: DRAWBAR,
  tuneToRecord: TUNE,
};

export const ETHER_PAD_RANGES: EngineRanges = {
  detuneCents: { min: 0, max: 50 },
  cutoffHz: { min: 100, max: 8000 },
  sweepRateHz: { min: 0.05, max: 2 },
  attackMs: { min: 3, max: 4000 },
  tuneToRecord: TUNE,
};

export const UPRIGHT_BASS_RANGES: EngineRanges = {
  subLevelPct: { min: 0, max: 100 },
  pluckCutoffHz: { min: 100, max: 4000 },
  decayMs: { min: 50, max: 2000 },
  tuneToRecord: TUNE,
};

export const RANGES: Readonly<Record<EngineKind, EngineRanges>> = {
  sampler: SAMPLER_RANGES,
  theremin: THEREMIN_RANGES,
  "music-box": MUSIC_BOX_RANGES,
  "parlour-organ": PARLOUR_ORGAN_RANGES,
  "ether-pad": ETHER_PAD_RANGES,
  "upright-bass": UPRIGHT_BASS_RANGES,
};
