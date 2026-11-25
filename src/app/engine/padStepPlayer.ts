// The Pad_Step_Row's Sequence: one 16-step Tone.Sequence at "16n", started at transport time 0 and
// looping, built the same way as the drum kit's (drums.ts). Lives in the lazy engine chunk.
// Tone is passed in (type-only import here), so table.ts stays the only static importer of "tone".
import type * as ToneNS from "tone";
import { STEPS } from "../audio/grid.js";
import type { PadStepRow } from "../audio/padStepRow.js";

type ToneModule = typeof ToneNS;

export interface PadSequence {
  /** Starts at Transport time 0 and loops 16 steps at "16n". Reads the row on every step. */
  sequence: ToneNS.Sequence<number>;
  dispose(): void;
}

/**
 * Pad numbering: PadStepRow cells hold pad NUMBERS 1..8 (what the player sees), while the table's
 * pad buffers and playPad take an INDEX 0..7. This function is the one place that converts.
 * Cells that are empty or hold anything outside 1..8 fire nothing.
 */
export function padIndexOf(cell: number | null | undefined): number | null {
  if (cell === null || cell === undefined) return null;
  if (!Number.isInteger(cell) || cell < 1 || cell > 8) return null;
  return cell - 1;
}

/**
 * Builds the sequence. Call after Tone.setContext(...).
 * `getRow` is read at each step, so an edit takes effect the next time that step comes round.
 * `firePad(index, time)` starts pad `index` (0..7) at the audio-clock `time` the Sequence passes in.
 */
export function createPadSequence(
  tone: ToneModule,
  getRow: (time?: number) => PadStepRow,
  firePad: (index: number, time: number) => void,
): PadSequence {
  const steps = Array.from({ length: STEPS }, (_, i) => i);
  const sequence = new tone.Sequence<number>(
    (time, step) => {
      const index = padIndexOf(getRow(time)[step]);
      if (index !== null) firePad(index, time);
    },
    steps,
    "16n",
  );
  sequence.loop = true;
  sequence.start(0);
  return {
    sequence,
    dispose() {
      sequence.dispose();
    },
  };
}
