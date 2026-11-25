// Chords of the Chord_Row (the-program R16, R17). Pure: no I/O, no DOM, no clock, no Web Audio.
import type { RecordKey } from "./recordKey.js";
import type { SnapMode } from "./rollNotes.js";
import { scaleRows } from "./scale.js";

/** "1".."7": the diatonic triad on that scale degree; "V7": the dominant seventh on degree 5. */
export type Chord = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "V7";
export const CHORDS: readonly Chord[] = ["1", "2", "3", "4", "5", "6", "7", "V7"];

export function isChord(v: unknown): v is Chord {
  return typeof v === "string" && (CHORDS as readonly string[]).includes(v);
}

/** C major: the key the chords use when the record has none (R16.9). */
export const NO_KEY: RecordKey = { tonic: 0, mode: "major", cents: 0 };

const MAJOR = [0, 2, 4, 5, 7, 9, 11] as const;
const MINOR = [0, 2, 3, 5, 7, 8, 10] as const;
type Quality = "major" | "minor" | "dim";
const MAJOR_Q: readonly Quality[] = ["major", "minor", "minor", "major", "major", "minor", "dim"];
const MINOR_Q: readonly Quality[] = ["minor", "dim", "major", "minor", "minor", "major", "major"];
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const NUMERALS = ["i", "ii", "iii", "iv", "v", "vi", "vii"] as const;

function keyOf(key: RecordKey | null): RecordKey {
  return key ?? NO_KEY;
}

/** The chord's root as a scale step 0..6 from the tonic. */
function stepOf(chord: Chord): number {
  return chord === "V7" ? 4 : Number(chord) - 1;
}

export function chordOffset(chord: Chord, key: RecordKey | null): { steps: number; semitones: number } {
  const k = keyOf(key);
  const steps = stepOf(chord);
  const table = k.mode === "minor" ? MINOR : MAJOR;
  return { steps, semitones: table[steps] as number };
}

function qualityOf(chord: Chord, key: RecordKey): Quality | "dom7" {
  if (chord === "V7") return "dom7";
  return ((key.mode === "minor" ? MINOR_Q : MAJOR_Q)[stepOf(chord)] as Quality);
}

/** The chord's pitch classes, root first. */
export function chordNotes(chord: Chord, key: RecordKey | null): number[] {
  const k = keyOf(key);
  const root = (k.tonic + chordOffset(chord, k).semitones) % 12;
  const q = qualityOf(chord, k);
  const shape = q === "major" ? [0, 4, 7] : q === "minor" ? [0, 3, 7] : q === "dim" ? [0, 3, 6] : [0, 4, 7, 10];
  return shape.map((i) => (root + i) % 12);
}

/** For example { name: "Cm", degree: "i" } or { name: "G7", degree: "V7" }. */
export function chordLabel(chord: Chord, key: RecordKey | null): { name: string; degree: string } {
  const k = keyOf(key);
  const root = NAMES[(k.tonic + chordOffset(chord, k).semitones) % 12] as string;
  const q = qualityOf(chord, k);
  if (q === "dom7") return { name: `${root}7`, degree: "V7" };
  const numeral = NUMERALS[stepOf(chord)] as string;
  if (q === "major") return { name: root, degree: numeral.toUpperCase() };
  if (q === "minor") return { name: `${root}m`, degree: numeral };
  return { name: `${root}dim`, degree: `${numeral}°` };
}

/** A Section's chords, one per Bar; absent means "1" on every Bar. */
export function chordsOf(section: { bars: number; chords?: readonly Chord[] }): readonly Chord[] {
  if (section.chords !== undefined && section.chords.length === section.bars) return section.chords;
  return Array.from({ length: section.bars }, () => "1" as Chord);
}

/** New Bars take the last Chord (or "1"); removed Bars drop theirs (R16.6). Absent stays absent. */
export function resizeChords(chords: readonly Chord[] | undefined, bars: number): Chord[] | undefined {
  if (chords === undefined) return undefined;
  const last = chords[chords.length - 1] ?? "1";
  return Array.from({ length: bars }, (_, i) => chords[i] ?? last);
}

export function setChord(chords: readonly Chord[] | undefined, bars: number, bar: number, chord: Chord): Chord[] {
  const base = chords !== undefined && chords.length === bars ? [...chords] : Array.from({ length: bars }, () => "1" as Chord);
  if (bar >= 0 && bar < bars) base[bar] = chord;
  return base;
}

const MIN_NOTE = 0;
const MAX_NOTE = 127;

/**
 * A note shifted by the Chord (R17.3, R17.4, R17.6). Scale mode: the note's nearest scale row moves
 * by the chord's scale steps (so it stays on the scale and octaves are kept). Chromatic mode: it moves
 * by the root's semitones. A result outside 0..127 moves by an octave toward the range. Chord "1" is
 * the identity.
 */
export function shiftNote(pitch: number, chord: Chord, key: RecordKey | null, mode: SnapMode): number {
  if (chord === "1") return pitch;
  const off = chordOffset(chord, key);
  if (mode === "chromatic") {
    let n = pitch + off.semitones;
    while (n > MAX_NOTE) n -= 12;
    while (n < MIN_NOTE) n += 12;
    return n;
  }
  return shiftSteps(pitch, off.steps, keyOf(key));
}

/** Moves a note by whole scale steps (negative goes down), with the octave range rule. */
export function shiftSteps(pitch: number, steps: number, key: RecordKey): number {
  const rows = scaleRows(key);
  let i = 0;
  let best = Number.POSITIVE_INFINITY;
  rows.forEach((r, j) => {
    const d = Math.abs(r - pitch);
    if (d < best) {
      best = d;
      i = j;
    }
  });
  let j = i + steps;
  while (j >= rows.length) j -= 7;
  while (j < 0) j += 7;
  return rows[j] as number;
}

/** The Bar (0-based) a step of a Section falls in. */
export function barOfStep(stepInSection: number): number {
  return Math.floor(stepInSection / 16);
}

/**
 * The pitch and length a note plays at, on step `stepInSection` of a Section with these Chords
 * (R17.2 to R17.5, R17.8). A part with Follow_Chords off, or no Chords, plays as written. A held
 * note ends at the Bar line where the Chord changes, so the next Bar starts at the new pitch.
 */
export function followNote(
  part: { followChords?: boolean; snapMode: SnapMode },
  note: { pitch: number; length: number },
  stepInSection: number,
  chords: readonly Chord[] | null,
  key: RecordKey | null,
): { pitch: number; length: number } {
  if (part.followChords !== true || chords === null || chords.length === 0) return { pitch: note.pitch, length: note.length };
  const bar = Math.min(chords.length - 1, barOfStep(stepInSection));
  const chord = chords[bar] ?? "1";
  const pitch = shiftNote(note.pitch, chord, key, part.snapMode);
  let length = note.length;
  for (let b = bar + 1; b < chords.length; b++) {
    const line = b * 16 - stepInSection;
    if (line >= length) break;
    if (chords[b] !== chord) {
      length = line;
      break;
    }
  }
  return { pitch, length };
}
