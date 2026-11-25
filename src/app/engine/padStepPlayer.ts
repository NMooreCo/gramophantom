// The Pad_Step_Row's Sequence: one 16-step Tone.Sequence at "16n", started at transport time 0 and
// looping, built the same way as the drum kit's (drums.ts). Lives in the lazy engine chunk.
// Tone is passed in (type-only import here), so table.ts stays the only static importer of "tone".
import type * as ToneNS from "tone";
import { STEPS } from "../audio/grid.js";
import type { PadRef, PadStepRow } from "../audio/padStepRow.js";

type ToneModule = typeof ToneNS;

export interface PadSequence {
  /** Starts at Transport time 0 and loops 16 steps at "16n". Reads the row on every step. */
  sequence: ToneNS.Sequence<number>;
  dispose(): void;
}

/**
 * The Pad_Ref a cell holds (the-program R5.1): a bank id and a Pad index 0..15. Anything else fires
 * nothing. The table resolves the ref against the Project's banks when it fires.
 */
export function padRefOf(cell: PadRef | null | undefined): PadRef | null {
  if (cell === null || cell === undefined || typeof cell !== "object") return null;
  if (typeof cell.bank !== "string" || !Number.isInteger(cell.pad) || cell.pad < 0 || cell.pad > 15) return null;
  return cell;
}
/**
 * Builds the sequence. Call after Tone.setContext(...).
 * `getRow` is read at each step, so an edit takes effect the next time that step comes round.
 * `firePad(ref, time)` starts the Pad `ref` points at, at the audio-clock `time` the Sequence passes in.
 */
export function createPadSequence(
  tone: ToneModule,
  getRow: (time?: number) => PadStepRow,
  firePad: (ref: PadRef, time: number) => void,
): PadSequence {
  const steps = Array.from({ length: STEPS }, (_, i) => i);
  const sequence = new tone.Sequence<number>(
    (time, step) => {
      const ref = padRefOf(getRow(time)[step]);
      if (ref !== null) firePad(ref, time);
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
