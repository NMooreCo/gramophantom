// "Vary the repeats" and the Variation Undo for the Program header (Arrange mode). Passed through Program's
// headerSlot, so ProgramProps gains no prop. aria-disabled keeps focus so the reason stays readable.

import { useId } from "react";
import type { UseVariations } from "./useVariations.js";
import { undoButtonLabel } from "./VariationPanel.js";
import "./variationpanel.css";

export function VaryRepeats({ variations: v }: { variations: UseVariations }) {
  const reasonId = useId();
  const blocked = v.repeatDisabledReason !== "";
  const undoBlocked = !v.canUndo;
  const line = v.notice !== "" ? v.notice : v.repeatDisabledReason;
  return (
    <div className="vr">
      <div className="vr-row">
        <button
          type="button"
          className="pb-btn"
          aria-label="Vary the repeats in the song"
          aria-disabled={blocked}
          aria-describedby={reasonId}
          onClick={() => {
            if (blocked) return;
            v.onRepeatPass();
          }}
        >
          Vary the repeats
        </button>
        <button
          type="button"
          className="pb-btn"
          aria-disabled={undoBlocked}
          onClick={() => {
            if (undoBlocked) return;
            v.onUndo();
          }}
        >
          {undoButtonLabel(v.undoLabel)}
        </button>
      </div>
      <p className="vp-reason vr-reason" id={reasonId} data-warn={line !== "" && v.notice !== ""}>
        {line}
      </p>
    </div>
  );
}
