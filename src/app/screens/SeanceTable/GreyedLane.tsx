import type { CSSProperties } from "react";
import { glowToken } from "../../lib/glow.js";

// A stem that did not pass the quality check: a row the same height as every other lane, dimmed,
// with its kind, disabled controls, a short note in the waveform area and no waveform. No audio is
// requested for it.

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
        <div className="lane-title">
          <span className="lane-dot" aria-hidden="true" />
          <span className="lane-name">{label}</span>
        </div>
        <div className="lane-controls">
          <span className="lane-buttons">
            <button type="button" className="st-toggle st-solo" aria-pressed={false} aria-label={`Solo ${label}`} title="Solo" disabled>
              S
            </button>
            <button type="button" className="st-toggle st-mute" aria-pressed={false} aria-label={`Mute ${label}`} title="Mute" disabled>
              M
            </button>
            <button type="button" className="st-toggle st-lock" aria-pressed={false} aria-label={`Lock ${label} to the session tempo`} title="Lock to the session tempo" disabled>
              L
            </button>
          </span>
          <input type="range" className="lane-volume" min={0} max={1} step={0.01} value={0} aria-label={`Volume ${label}`} disabled readOnly />
        </div>
      </div>
      <div className="lane-wave lane-wave-empty" data-lane={kind}>
        <span className="lane-greyed-note">{GREYED_NOTE}</span>
      </div>
    </div>
  );
}
