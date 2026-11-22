// Pure step-grid logic: pattern, voices at a step, step timing, keyboard cursor.
// No I/O, no clock, no Web Audio.

export const DRUM_VOICES = ["kick", "snare", "closed-hat", "open-hat", "clap"] as const;
export type DrumVoice = (typeof DRUM_VOICES)[number];

export const STEPS = 16;

/** [voice][step], 5 x 16. Voice order follows DRUM_VOICES. */
export type Pattern = readonly (readonly boolean[])[];

export interface Cursor {
  voice: number;
  step: number;
}

export function emptyPattern(): Pattern {
  return DRUM_VOICES.map(() => Array.from({ length: STEPS }, () => false));
}

/** Returns a new pattern with one cell flipped. Out-of-range cells return the pattern unchanged. */
export function togglePattern(pattern: Pattern, voice: number, step: number): Pattern {
  if (
    !Number.isInteger(voice) || !Number.isInteger(step) ||
    voice < 0 || voice >= pattern.length || step < 0 || step >= STEPS
  ) {
    return pattern;
  }
  return pattern.map((row, v) =>
    v === voice ? row.map((on, s) => (s === step ? !on : on)) : row,
  );
}

/** The voices switched on at a step, in DRUM_VOICES order. */
export function voicesAt(pattern: Pattern, step: number): DrumVoice[] {
  if (!Number.isInteger(step) || step < 0 || step >= STEPS) return [];
  const out: DrumVoice[] = [];
  DRUM_VOICES.forEach((name, v) => {
    if (pattern[v]?.[step]) out.push(name);
  });
  return out;
}

/** Seconds per sixteenth note at tempo t (BPM). */
export function stepSeconds(t: number): number {
  return 60 / (t * 4);
}

/** Seconds for one 16-step pass (one bar) at tempo t (BPM). */
export function passSeconds(t: number): number {
  return 240 / t;
}

/** Moves the keyboard cursor, clamping at the edges. Home and End go to the first and last step of the row. */
export function moveCursor(cursor: Cursor, key: string): Cursor {
  const clamp = (n: number, max: number) => Math.min(Math.max(n, 0), max);
  const lastVoice = DRUM_VOICES.length - 1;
  switch (key) {
    case "ArrowLeft":
      return { voice: cursor.voice, step: clamp(cursor.step - 1, STEPS - 1) };
    case "ArrowRight":
      return { voice: cursor.voice, step: clamp(cursor.step + 1, STEPS - 1) };
    case "ArrowUp":
      return { voice: clamp(cursor.voice - 1, lastVoice), step: cursor.step };
    case "ArrowDown":
      return { voice: clamp(cursor.voice + 1, lastVoice), step: cursor.step };
    case "Home":
      return { voice: cursor.voice, step: 0 };
    case "End":
      return { voice: cursor.voice, step: STEPS - 1 };
    default:
      return cursor;
  }
}
