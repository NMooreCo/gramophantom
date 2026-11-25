// Chords of the Chord_Row (the-program R16, R17). Pure: no I/O, no DOM, no clock, no Web Audio.

/** "1".."7": the diatonic triad on that scale degree; "V7": the dominant seventh on degree 5. */
export type Chord = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "V7";
export const CHORDS: readonly Chord[] = ["1", "2", "3", "4", "5", "6", "7", "V7"];

export function isChord(v: unknown): v is Chord {
  return typeof v === "string" && (CHORDS as readonly string[]).includes(v);
}
