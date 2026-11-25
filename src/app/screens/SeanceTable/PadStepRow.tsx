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
import type { PadRef, PadStepRow as PadStepRowData } from "../../audio/padStepRow";
import { bankLetter } from "../../audio/padBank";
import type { PadBank } from "../../audio/padBank";
import { padKeyLabel } from "../../audio/padKeys";
import "./padstep.css";
export interface PadStepRowProps {
  /** 16 entries: a Pad_Ref (bank id and pad index 0..15), or null for an empty step. */
  row: PadStepRowData;
  /** The Project's banks: a cell whose bank is gone shows as empty. */
  banks?: readonly PadBank[];
  /** The Current_Bank (index into banks): keys 1 to 8 and Enter pick its Pads. */
  currentBank?: number;
  /** A step (0 to 15) to mark as playing, or null/absent for none. */
  playingStep?: number | null;
  /** Called with the step (0 to 15) and the new Pad_Ref, or null to empty it. */
  onSet: (step: number, pad: PadRef | null) => void;
  recordArmed: boolean;
  canUndo: boolean;
  onRecord: () => void;
  onUndoTake: () => void;
}
const STEP_COUNT = 16;
const BANK_PADS = 16;
const DEFAULT_BANKS: readonly PadBank[] = [];
function bankIndexOf(banks: readonly PadBank[], ref: PadRef | null): number {
  if (ref === null) return -1;
  return banks.findIndex((b) => b.id === ref.bank);
}
/** The cell's lettering, for example "A9" (bank A, pad 9), or null when empty or the bank is gone. */
export function cellLetters(banks: readonly PadBank[], ref: PadRef | null): string | null {
  const i = bankIndexOf(banks, ref);
  if (ref === null || i < 0) return null;
  return `${bankLetter(i)}${padKeyLabel(ref.pad)}`;
}
/** "Bank A pad 9 (A), step 5, on" or "Step 5, empty". */
export function padStepCellName(banks: readonly PadBank[], ref: PadRef | null, step: number): string {
  const i = bankIndexOf(banks, ref);
  if (ref === null || i < 0) return `Step ${step + 1}, empty`;
  return `Bank ${bankLetter(i)} pad ${ref.pad + 1} (${padKeyLabel(ref.pad)}), step ${step + 1}, on`;
}
/** The next ref when cycling through the Current_Bank: empty, pad 1 ... pad 16, empty. */
export function nextPad(ref: PadRef | null, bankId: string | undefined): PadRef | null {
  if (bankId === undefined) return null;
  if (ref === null || ref.bank !== bankId) return { bank: bankId, pad: 0 };
  return ref.pad >= BANK_PADS - 1 ? null : { bank: bankId, pad: ref.pad + 1 };
}export function PadStepRow({
  row,
  banks = DEFAULT_BANKS,
  currentBank = 0,
  playingStep = null,
  onSet,
  recordArmed,
  canUndo,
  onRecord,
  onUndoTake,
}: PadStepRowProps) {
  const bankId = banks[currentBank]?.id ?? banks[0]?.id;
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
    } else if (/^Digit[1-8]$/.test(event.code) && !event.shiftKey) {
      event.preventDefault();
      if (bankId !== undefined) onSet(step, { bank: bankId, pad: Number(event.code.slice(5)) - 1 });
    } else if (key === "Delete" || key === "Backspace") {
      event.preventDefault();
      onSet(step, null);
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      onSet(step, nextPad(current, bankId));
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
            const letter = cellLetters(banks, pad);
            const playing = playingStep === step;
            return (
              <button
                key={step}
                type="button"
                className="psr-cell"
                aria-label={padStepCellName(banks, pad, step)}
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
                onClick={() => onSet(step, nextPad(letter === null ? null : pad, bankId))}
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
        Left and Right move between steps. Keys 1 to 8 set a pad of the current bank, Enter cycles its pads, Delete empties the step.
      </p>
    </div>
  );
}
