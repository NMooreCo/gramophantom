import type { CSSProperties } from "react";
import { glowToken } from "../../lib/glow.js";

// A stem that did not pass the quality check: a row with its kind, a plain note, disabled
// controls and no waveform. No audio is requested for it.

export const GREYED_NOTE = "didn't separate cleanly yet";

export function GreyedLane({ kind, label }: { kind: string; label: string }) {
  return (
    <div
      className="lane lane-greyed"
      data-lane={kind}
      data-kind={kind}
      role="group"
      aria-label={`${label}, did not separate cleanly yet`}
      style={{ "--lane-glow": `var(--${glowToken(kind)})` } as CSSProperties}
    >
      <div className="lane-head">
        <span className="lane-name">{label}</span>
        <span className="lane-greyed-note">{GREYED_NOTE}</span>
        <span className="lane-buttons">
          <button type="button" className="st-toggle st-solo" aria-pressed={false} aria-label={`Solo ${label}`} disabled>
            Solo
          </button>
          <button type="button" className="st-toggle st-mute" aria-pressed={false} aria-label={`Mute ${label}`} disabled>
            Mute
          </button>
          <button type="button" className="st-toggle st-lock" aria-pressed={false} aria-label={`Lock ${label} to the session tempo`} disabled>
            Lock
          </button>
        </span>
        <input type="range" className="lane-volume" min={0} max={1} step={0.01} value={0} aria-label={`Volume ${label}`} disabled readOnly />
      </div>
      <div className="lane-wave lane-wave-empty" data-lane={kind} aria-hidden="true" />
    </div>
  );
}
