// Music box parameter function (Requirements 5.1, 5.5, 5.9). Pure: no Web Audio, no clock, no I/O.
// Tune-to-record is applied by paramsFor in index.ts, never here.

import { noteFreq } from "./theremin.js";
import type { VoiceParams } from "./types.js";

/**
 * An FM bell: a carrier at the note's frequency and a modulator at
 * `fmRatio` times that. The modulation index is `fmDepthPct` as a fraction of
 * the carrier frequency, so a full-depth bell sweeps the carrier by its own
 * frequency. The tone rings out over `decayMs` and has no sustain.
 */
export function musicBoxParams(params: Readonly<Record<string, number>>, note: number): VoiceParams {
  const p = (k: string): number => params[k] as number;
  const carrier = noteFreq(note);
  const ratio = p("fmRatio");
  const modulator = carrier * ratio;
  const depth = p("fmDepthPct") / 100;
  return {
    freqs: [carrier, modulator],
    gains: [1, depth * carrier],
    times: { attack: 0.003, decay: p("decayMs") / 1000, sustain: 0, release: 0.08 },
    extra: {
      fmRatio: ratio,
      fmDepth: depth,
      modulationIndex: depth,
    },
  };
}
