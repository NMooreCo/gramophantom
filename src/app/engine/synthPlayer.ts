// The synth parts' Sequence: one Tone.Sequence at "16n", looping, started at transport time 0, built
// the same way as drums.ts and padStepPlayer.ts. Lives in the lazy engine chunk.
// Tone is passed in (type-only import here), so table.ts stays the only static importer of "tone".
import type * as ToneNS from "tone";
import { STEPS_PER_BAR } from "../audio/rollNotes.js";
import type { SynthPart } from "../audio/rollNotes.js";
import { notesAtStep, sceneSteps } from "../audio/bounceSchedule.js";

type ToneModule = typeof ToneNS;

export interface SynthSequence {
  sequence: ToneNS.Sequence<number>;
  /** Restart the step counter at once. */
  reset(): void;
  /** Restart the step counter on the first step whose audio time is >= `time` (a scene switch). */
  resetAt(time: number): void;
  dispose(): void;
}

// The pure step rules live in audio/bounceSchedule.ts so the bounce uses the same ones.
export { notesAtStep, sceneSteps } from "../audio/bounceSchedule.js";
export type { StartedNote } from "../audio/bounceSchedule.js";

export interface SynthPlayerHooks {
  /** Read on every step, so edits apply the next time round. */
  getParts: (time?: number) => readonly SynthPart[];
  noteOn: (partIndex: number, pitch: number, velocity: number, time: number) => void;
  noteOff: (partIndex: number, pitch: number, time: number) => void;
  /** Seconds in one 16th at the current tempo. Defaults to Tone.Time("16n").toSeconds(). */
  getStepSeconds?: () => number;
}

/** Builds the sequence. Call after Tone.setContext(...). The part's index in getParts() is its id. */
export function createSynthSequence(tone: ToneModule, hooks: SynthPlayerHooks): SynthSequence {
  let counter = 0;
  let resetTime: number | null = null;
  const stepSeconds = hooks.getStepSeconds ?? (() => tone.Time("16n").toSeconds());
  const steps = Array.from({ length: STEPS_PER_BAR }, (_, i) => i);
  const sequence = new tone.Sequence<number>(
    (time) => {
      if (resetTime !== null && time >= resetTime - 1e-4) {
        counter = 0;
        resetTime = null;
      }
      const parts = hooks.getParts(time);
      if (parts.length > 0) {
        const total = sceneSteps(parts);
        const here = counter % total;
        const secs = stepSeconds();
        for (const { partIndex, note } of notesAtStep(parts, here)) {
          hooks.noteOn(partIndex, note.pitch, note.velocity, time);
          hooks.noteOff(partIndex, note.pitch, time + note.length * secs);
        }
        counter = (here + 1) % total;
      } else {
        counter = 0;
      }
    },
    steps,
    "16n",
  );
  sequence.loop = true;
  sequence.start(0);
  return {
    sequence,
    reset() {
      counter = 0;
      resetTime = null;
    },
    resetAt(time) {
      resetTime = time;
    },
    dispose() {
      sequence.dispose();
    },
  };
}
