// Upright bass parameter function (Requirements 5.1, 5.8, 5.9). Pure: no Web Audio, no clock, no I/O.
// Tune-to-record is applied by paramsFor in index.ts, never here.

import type { VoiceParams } from "./types.js";
import { noteFreq } from "./theremin.js";

/** A sub sine under a plucked, low-passed noise burst. */
export function uprightBassParams(params: Readonly<Record<string, number>>, note: number): VoiceParams {
  const p = (k: string): number => params[k] as number;
  const sub = p("subLevelPct") / 100;
  return {
    // Fundamental plus a sub-octave; the pluck burst is shaped by `pluckCutoffHz`.
    freqs: [noteFreq(note), noteFreq(note) / 2],
    gains: [1 - sub * 0.5, sub],
    times: { attack: 0.005, decay: p("decayMs") / 1000, sustain: 0, release: 0.08 },
    extra: {
      pluckCutoffHz: p("pluckCutoffHz"),
      subLevel: sub,
    },
  };
}
