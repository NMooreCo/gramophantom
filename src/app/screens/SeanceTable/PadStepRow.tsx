// The Pad_Step_Row: 16 steps, each empty or holding one of the 8 pads. Controlled and presentational:
// the row comes in as a prop and every change goes out through onSet.
//
// Keyboard (one tab stop for the 16 cells, roving tabindex):
//   Left / Right   move one step (Home and End jump to step 1 and step 16)
//   1 to 8         put that pad on the focused step
//   Enter, Space   cycle the focused step: empty, pad 1, pad 2 ... pad 8, empty
//   Delete, Backspace   empty the focused step
// A click or tap cycles the step the same way. The key letter of the pad shows in each filled cell.

import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { PAD_KEYS } from "../../audio/chop";
import type { PadStepRow as PadStepRowData } from "../../audio/padStepRow";
import "./padstep.css";

export interface PadStepRowProps {
  /** 16 entries: a pad number 1 to 8, or null for an empty step. */
  row: PadStepRowData;
  /** A step (0 to 15) to mark as playing, or null/absent for none. */
  playingStep?: number | null;
  /** Called with the step (0 to 15) and the new pad (1 to 8) or null to empty it. */
  onSet: (step: number, pad: number | null) => void;
  recordArmed: boolean;
  canUndo: boolean;
  onRecord: () => void;
  onUndoTake: () => void;
}

const STEP_COUNT = 16;
const PAD_COUNT = PAD_KEYS.length;

function padLetter(pad: number | null): string | null {
  if (pad === null || !Number.isInteger(pad) || pad < 1 || pad > PAD_COUNT) return null;
  return PAD_KEYS[pad - 1] ?? null;
}

/** "Pad 3 (D), step 5, on" or "Step 5, empty". */
export function padStepCellName(pad: number | null, step: number): string {
  const letter = padLetter(pad);
  return letter === null ? `Step ${step + 1}, empty` : `Pad ${pad} (${letter}), step ${step + 1}, on`;
}

/** The next pad when cycling: empty, 1 ... 8, empty. */
export function nextPad(pad: number | null): number | null {
  if (pad === null) return 1;
  return pad >= PAD_COUNT ? null : pad + 1;
}

export function PadStepRow({ row, playingStep = null, onSet, recordArmed, canUndo, onRecord, onUndoTake }: PadStepRowProps) {
  const [cursor, setCursor] = useState(0);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);

  const focusStep = (step: number): void => {
    setCursor(step);
    cells.current[step]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, step: number): void => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const current = row[step] ?? null;
    const { key } = event;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      event.preventDefault();
      const to = Math.min(STEP_COUNT - 1, Math.max(0, step + (key === "ArrowRight" ? 1 : -1)));
      focusStep(to);
    } else if (key === "Home" || key === "End") {
      event.preventDefault();
      focusStep(key === "Home" ? 0 : STEP_COUNT - 1);
    } else if (/^[1-8]$/.test(key)) {
      event.preventDefault();
      onSet(step, Number(key));
    } else if (key === "Delete" || key === "Backspace") {
      event.preventDefault();
      onSet(step, null);
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      onSet(step, nextPad(current));
    }
  };

  return (
    <div className="psr">
      <div className="psr-bar">
        <button
          type="button"
          className="psr-btn psr-record"
          aria-pressed={recordArmed}
          data-armed={recordArmed ? "true" : undefined}
          onClick={onRecord}
        >
          Record
        </button>
        <button type="button" className="psr-btn" disabled={!canUndo} onClick={onUndoTake}>
          Undo take
        </button>
      </div>
      <div className="psr-roll">
        <div className="psr-cells" role="group" aria-label="Pad step row" aria-describedby="psr-help">
          {Array.from({ length: STEP_COUNT }, (_, step) => {
            const pad = row[step] ?? null;
            const letter = padLetter(pad);
            const playing = playingStep === step;
            return (
              <button
                key={step}
                type="button"
                className="psr-cell"
                aria-label={padStepCellName(pad, step)}
                data-on={letter !== null ? "true" : undefined}
                data-playing={playing ? "true" : undefined}
                aria-current={playing ? "step" : undefined}
                tabIndex={cursor === step ? 0 : -1}
                ref={(el) => {
                  cells.current[step] = el;
                }}
                onFocus={() => {
                  if (cursor !== step) setCursor(step);
                }}
                onKeyDown={(e) => onKeyDown(e, step)}
                onClick={() => onSet(step, nextPad(pad))}
              >
                <span className="psr-key" aria-hidden="true">
                  {letter ?? ""}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="psr-help" id="psr-help">
        Left and Right move between steps. Keys 1 to 8 set a pad, Enter cycles pads, Delete empties the step.
      </p>
    </div>
  );
}
