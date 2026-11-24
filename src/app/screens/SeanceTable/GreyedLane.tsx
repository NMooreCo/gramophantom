import type { CSSProperties } from "react";
import { glowToken } from "../../lib/glow.js";

// A stem that did not pass the quality check: a row the same height as every other lane, greyed and
// hatched, with a dashed edge and one fixed sentence in the waveform area. It never shows the owner's
// review notes, only the stem's name. No controls and no audio request.

export const GREYED_NOTE = "didn't come through cleanly";

export function GreyedLane({ kind, label }: { kind: string; label: string }) {
  return (
    <div
      className="lane lane-greyed"
      data-lane={kind}
      data-kind={kind}
      role="group"
      aria-label={`${label}, ${GREYED_NOTE}`}
      style={{ "--lane-glow": `var(--${glowToken(kind)})` } as CSSProperties}
    >
      <div className="lane-head">
        <div className="lane-title">
          <span className="lane-dot" aria-hidden="true" />
          <span className="lane-name">{label}</span>
          <span className="st-ribbon-status lane-greyed-short" aria-hidden="true">
            {"didn't come through"}
          </span>
        </div>
      </div>
      <div className="lane-wave lane-wave-empty" data-lane={kind}>
        <span className="lane-greyed-note" aria-hidden="true">
          The {label} {GREYED_NOTE}.
        </span>
      </div>
    </div>
  );
}
