import type { CSSProperties } from "react";
import { isAudible } from "../../lib/seance.js";
import type { Mix, Ribbon } from "../../lib/seance.js";

// The stems, risen out of the record: one glowing ribbon each, with its name and two toggles.
// Solo and mute are real toggle buttons, and their labels name the stem they belong to.

interface Props {
  ribbons: readonly Ribbon[];
  mix: Mix;
  onSolo: (kind: string) => void;
  onMute: (kind: string) => void;
}

export function RibbonList({ ribbons, mix, onSolo, onMute }: Props) {
  return (
    <ul className="st-ribbons" aria-label="Stems">
      {ribbons.map((r, i) => {
        const soloed = mix.solo.includes(r.kind);
        const muted = mix.mute.includes(r.kind);
        const quiet = !isAudible(mix, r.kind);
        return (
          <li key={r.kind} className={`st-ribbon${quiet ? " st-ribbon-quiet" : ""}`} style={{ "--i": i } as CSSProperties}>
            <span className="st-ribbon-name">{r.label}</span>
            <span className="st-ribbon-buttons">
              <button type="button" className="st-toggle st-solo" aria-pressed={soloed} aria-label={`Solo ${r.label}`} onClick={() => onSolo(r.kind)}>
                Solo
              </button>
              <button type="button" className="st-toggle st-mute" aria-pressed={muted} aria-label={`Mute ${r.label}`} onClick={() => onMute(r.kind)}>
                Mute
              </button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
