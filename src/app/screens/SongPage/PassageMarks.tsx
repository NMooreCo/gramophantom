// Passage marks (better-songs 16.1): a drawn layer over one Lane's unchanged waveform, one labelled band for each
// Scene's `phrase`. Pointer-transparent. The bands are aria-hidden; the Scene names reach assistive tech through a
// visually hidden list. A Scene with no `phrase` draws nothing and raises no error.
// A band is labelled with its Scene letter (A, B, C, D), which always fits and matches "Scene A" on the Section strip;
// the full name stays in the hidden list (song-timing polish).

import type { CSSProperties } from "react";
import { SCENE_LETTERS } from "../../audio/sceneModel.js";
import type { SceneSlot } from "../../audio/sceneModel.js";
import { passageMarks } from "./passageMarkMath.js";

export interface PassageMarksProps {
  scenes: readonly SceneSlot[];
  /** Length of this Lane's waveform in seconds. */
  duration: number;
  /** Index of the Scene the playing Section uses, or null. */
  activeScene: number | null;
}

export function PassageMarks({ scenes, duration, activeScene }: PassageMarksProps) {
  const marks = passageMarks(scenes, duration);
  if (marks.length === 0) return null;
  const pct = (f: number): string => `${f * 100}%`;
  return (
    <div className="pm-layer">
      <ul className="pm-names">
        {marks.map((m) => (
          <li key={m.scene}>{m.scene === activeScene ? `${m.name} (playing)` : m.name}</li>
        ))}
      </ul>
      <div className="pm-bands" aria-hidden="true">
        {marks.map((m) => (
          <div
            key={m.scene}
            className="pm-band"
            data-active={m.scene === activeScene ? "true" : "false"}
            style={{ left: pct(m.left), width: pct(m.width) } as CSSProperties}
          >
            <span className="pm-label">{SCENE_LETTERS[m.scene] ?? m.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
