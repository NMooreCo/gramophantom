// The audition phrase: a fixed eight-note run up the record's scale, for "Audition" (Requirement 20.14).
// Pure: no I/O, no DOM, no clock, no randomness. The same key always gives the same phrase.

import type { RecordKey } from "./recordKey.js";
import { scaleRows } from "./scale.js";

/** One note of the phrase. Steps are 16ths: startStep counts from 0, steps is the length. */
export interface AuditionNote {
  note: number; // MIDI pitch
  startStep: number;
  steps: number;
  velocity: number; // 1..127
}

export const AUDITION_NOTE_COUNT = 8;
const OCTAVE_4_C = 60; // C4
const STEPS_PER_NOTE = 2; // eighth notes
const VELOCITY = 96;

/**
 * Eight ascending notes from the key's tonic at octave 4 (C4 plus the tonic pitch class),
 * on the key's scale. With no key: C major from C4.
 */
export function auditionPhrase(key: RecordKey | null): AuditionNote[] {
  const effective: RecordKey = key ?? { tonic: 0, mode: "major", cents: 0 };
  const root = OCTAVE_4_C + effective.tonic;
  const pitches = scaleRows(effective)
    .filter((p) => p >= root)
    .slice(0, AUDITION_NOTE_COUNT);
  return pitches.map((note, i) => ({
    note,
    startStep: i * STEPS_PER_NOTE,
    steps: STEPS_PER_NOTE,
    velocity: VELOCITY,
  }));
}
