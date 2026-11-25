// Parlour organ parameter function (Requirements 5.1, 5.6, 5.9). Pure: no Web Audio, no clock, no I/O.
// Tune-to-record is applied by paramsFor in index.ts, never here.

import type { VoiceParams } from "./types.js";
import { noteFreq } from "./theremin.js";

/** Pitch of each drawbar as a multiple of the played note (16', 5 1/3', 8', 4', 2 2/3', 2', 1 3/5', 1 1/3', 1'). */
export const DRAWBAR_RATIOS: readonly number[] = [0.5, 1.5, 1, 2, 3, 4, 5, 6, 8];

/** Nine additive sine partials. Each gain is its drawbar (0..8) over 8, scaled so the sum never exceeds 1. */
export function parlourOrganParams(params: Readonly<Record<string, number>>, note: number): VoiceParams {
  const base = noteFreq(note);
  const levels = DRAWBAR_RATIOS.map((_, i) => (params[`drawbar${i + 1}`] as number) / 8);
  const total = levels.reduce((a, b) => a + b, 0);
  const scale = total > 1 ? 1 / total : 1;
  return {
    freqs: DRAWBAR_RATIOS.map((r) => base * r),
    gains: levels.map((l) => l * scale),
    times: { attack: 0.01, decay: 0, sustain: 1, release: 0.08 },
    extra: {},
  };
}
