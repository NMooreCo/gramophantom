// Theremin parameter function (Requirement 5.4). Pure: no Web Audio, no clock, no I/O.
// Tune-to-record is applied by paramsFor in index.ts, never here.

import type { VoiceParams } from "./types.js";

/** Equal-tempered frequency of a MIDI note, A4 (69) = 440 Hz. */
export function noteFreq(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

/** A sine voice with vibrato and portamento. */
export function thereminParams(params: Readonly<Record<string, number>>, note: number): VoiceParams {
  const p = (k: string): number => params[k] as number;
  return {
    freqs: [noteFreq(note)],
    gains: [1],
    times: { attack: 0.03, decay: 0, sustain: 1, release: 0.12 },
    extra: {
      vibratoRateHz: p("vibratoRateHz"),
      vibratoDepthCents: p("vibratoDepthCents"),
      portamentoSec: p("portamentoMs") / 1000,
    },
  };
}
