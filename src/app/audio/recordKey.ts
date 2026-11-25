// The record's musical key, parsed from a stem's `musicalKey` string.
// Pure: no I/O, no DOM, no clock, no Web Audio.

export type Tonic = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export interface RecordKey {
  tonic: Tonic; // pitch class, C = 0 .. B = 11
  mode: "major" | "minor";
  cents: number; // whole number, -50..50
}

// Sharps only, as the pipeline writes them.
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;

const KEY_PATTERN = /^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B) (major|minor) ([+-]\d{1,2})c$/;

export function parseRecordKey(text: string): RecordKey | null {
  if (typeof text !== "string") return null;
  const m = KEY_PATTERN.exec(text);
  if (m === null) return null;
  const tonic = NAMES.indexOf(m[1] as (typeof NAMES)[number]);
  if (tonic < 0) return null;
  const cents = Number(m[3]);
  if (!Number.isInteger(cents) || cents < -50 || cents > 50) return null;
  return {
    tonic: tonic as Tonic,
    mode: m[2] as "major" | "minor",
    cents: cents === 0 ? 0 : cents, // never -0
  };
}

export function formatRecordKey(key: RecordKey): string {
  const sign = key.cents < 0 ? "-" : "+";
  return `${NAMES[key.tonic]} ${key.mode} ${sign}${Math.abs(key.cents)}c`;
}
