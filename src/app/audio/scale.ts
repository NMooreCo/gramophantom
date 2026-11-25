// Scale helpers for the melodic roll. Pure: no I/O, no DOM, no clock, no Web Audio.
import type { RecordKey } from "./recordKey.js";

const MAJOR = [0, 2, 4, 5, 7, 9, 11] as const;
const MINOR = [0, 2, 3, 5, 7, 8, 10] as const;

const MIN_NOTE = 0;
const MAX_NOTE = 127;

function intervals(key: RecordKey): readonly number[] {
  return key.mode === "minor" ? MINOR : MAJOR;
}

/** Every MIDI note 0..127 on the key's major or minor scale, ascending. */
export function scaleRows(key: RecordKey): number[] {
  const steps = intervals(key);
  const rows: number[] = [];
  for (let n = MIN_NOTE; n <= MAX_NOTE; n++) {
    const degree = (((n - key.tonic) % 12) + 12) % 12;
    if (steps.includes(degree)) rows.push(n);
  }
  return rows;
}

/**
 * The nearest note on the key's scale. A tie goes to the lower note.
 * Input is clamped and rounded to a whole note in 0..127; output is always in 0..127.
 */
export function snapToScale(note: number, key: RecordKey): number {
  const n = Number.isFinite(note)
    ? Math.min(MAX_NOTE, Math.max(MIN_NOTE, Math.round(note)))
    : MIN_NOTE;
  const rows = scaleRows(key);
  let best = rows[0] as number;
  let bestDist = Math.abs(n - best);
  for (const r of rows) {
    const d = Math.abs(n - r);
    if (d < bestDist) {
      best = r;
      bestDist = d; // strict <, so on a tie the earlier (lower) note stays
    }
  }
  return best;
}
