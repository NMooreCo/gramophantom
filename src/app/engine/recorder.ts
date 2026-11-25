// Pad recorder: while armed and playing, a pad hit is written to the Pad_Step_Row
// at the current beat position. Dependencies are injected; this file touches no audio.

import { pushTake, setStep, undoTake as popTake, wrapStep, type PadStepRow, type Take } from "../audio/padStepRow";

const STEPS_PER_BEAT = 4;

export interface RecorderDeps {
  getState(): { playing: boolean };
  beatPosition(): number;
  getRow(): PadStepRow;
  setRow(row: PadStepRow): void;
  announce(text: string): void;
}

export interface Recorder {
  arm(): "armed" | "not-playing";
  disarm(): void;
  onStop(): void;
  hit(padIndex: number): void;
  undoTake(): void;
  takes(): number;
  armed(): boolean;
}

export function createRecorder(deps: RecorderDeps): Recorder {
  let isArmed = false;
  let log: readonly Take[] = [];
  let before: PadStepRow | null = null;
  let hits = 0;

  function closeTake(): void {
    if (before !== null && hits > 0) {
      log = pushTake(log, { before, after: deps.getRow() });
    }
    before = null;
    hits = 0;
  }

  function disarm(): void {
    if (!isArmed) return;
    isArmed = false;
    closeTake();
    deps.announce("Recording off");
  }

  return {
    arm() {
      if (!deps.getState().playing) {
        deps.announce("Press play first to record");
        return "not-playing";
      }
      if (!isArmed) {
        isArmed = true;
        before = deps.getRow();
        hits = 0;
      }
      deps.announce("Recording");
      return "armed";
    },
    disarm,
    onStop: disarm,
    hit(padIndex) {
      if (!isArmed || !deps.getState().playing) return;
      if (!Number.isInteger(padIndex) || padIndex < 0 || padIndex > 7) return;
      const step = wrapStep(deps.beatPosition() * STEPS_PER_BEAT);
      deps.setRow(setStep(deps.getRow(), step, padIndex + 1));
      hits += 1;
    },
    undoTake() {
      const { log: next, restored } = popTake(log);
      if (restored === null) return;
      log = next;
      deps.setRow(restored);
      deps.announce("Take undone");
    },
    takes: () => log.length,
    armed: () => isArmed,
  };
}
