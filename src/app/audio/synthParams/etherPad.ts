// Ether pad parameter function (Requirements 5.1, 5.7, 5.9). Pure: no Web Audio, no clock, no I/O.
// Tune-to-record is applied by paramsFor in index.ts, never here.

import { noteFreq } from "./theremin.js";
import type { VoiceParams } from "./types.js";

/** Frequency shifted by a number of cents. */
function shiftCents(freq: number, cents: number): number {
  return freq * Math.pow(2, cents / 1200);
}

/**
 * Three sawtooth oscillators at -detune, 0 and +detune cents around the note,
 * summed at equal gain (so the total stays at 1). The Engine runs them through
 * a low-pass filter at `cutoffHz`, swept by a slow LFO at `sweepRateHz`.
 * The attack is `attackMs`; the pad sustains fully and releases slowly.
 */
export function etherPadParams(params: Readonly<Record<string, number>>, note: number): VoiceParams {
  const p = (k: string): number => params[k] as number;
  const base = noteFreq(note);
  const detune = p("detuneCents");
  return {
    freqs: [shiftCents(base, -detune), base, shiftCents(base, detune)],
    gains: [1 / 3, 1 / 3, 1 / 3],
    times: { attack: p("attackMs") / 1000, decay: 0, sustain: 1, release: 0.8 },
    extra: {
      detuneCents: detune,
      cutoffHz: p("cutoffHz"),
      sweepRateHz: p("sweepRateHz"),
    },
  };
}
