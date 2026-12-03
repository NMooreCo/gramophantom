// The text of the Song_Page's Section_Strip: one cell per Section. Pure: no DOM, no I/O.
// Which spirits sound uses the table's own rules (isAudible, ribbonLabel); nothing is relabelled here.

import type { ProjectFile } from "../../audio/projectSchema.js";
import { isFormSceneName, SCENE_LETTERS, SCENE_SLOTS } from "../../audio/sceneModel.js";
import type { Scene } from "../../audio/sceneModel.js";
import { isAudible, ribbonLabel } from "../../lib/seance.js";
import type { Mix } from "../../lib/seance.js";

export interface SectionCell {
  /** 1-based position in the song. */
  readonly number: number;
  /** The Scene's form name (Intro, Verse, Chorus, Break) when it has one, else its letter. */
  readonly sceneName: string;
  /** The Scene's slot letter, "" for a missing Scene. Shown as secondary text when it differs from the name. */
  readonly sceneLetter?: string;
  /** "8 bars", "1 bar". */
  readonly barsText: string;
  /** Stem_Kind labels of the spirits that sound ("voice", "band", "piano"). */
  readonly spirits: readonly string[];
  readonly hasDrums: boolean;
  /** The Section's Scene slot is empty or out of range. */
  readonly missingScene: boolean;
}

function barsText(bars: number): string {
  return `${bars} ${bars === 1 ? "bar" : "bars"}`;
}

function sceneAt(project: ProjectFile, index: number): Scene | null {
  if (!Number.isInteger(index) || index < 0 || index >= SCENE_SLOTS) return null;
  return project.scenes[index] ?? null;
}

/**
 * The polite announcement for the playing Section: "Section 3 of 6: Chorus, 8 bars".
 * Empty while stopped (or when the index is out of range), so nothing is announced before Play.
 */
export function sectionAnnouncement(cells: readonly SectionCell[], playingIndex: number | null): string {
  if (playingIndex === null) return "";
  const cell = cells[playingIndex];
  if (cell === undefined) return "";
  const name = cell.missingScene ? "empty scene" : cell.sceneName;
  return `Section ${cell.number} of ${cells.length}: ${name}, ${cell.barsText}`;
}

export function sectionStripCells(project: ProjectFile): readonly SectionCell[] {
  return project.song.map((section, i): SectionCell => {
    const scene = sceneAt(project, section.sceneIndex);
    const base = { number: i + 1, barsText: barsText(section.bars) };
    const letter = scene === null ? "" : (SCENE_LETTERS[section.sceneIndex] ?? "");
    if (scene === null) return { ...base, sceneName: "", sceneLetter: "", spirits: [], hasDrums: false, missingScene: true };

    const kinds = Object.keys(scene.lanes);
    const mix: Mix = {
      solo: kinds.filter((k) => scene.lanes[k]?.solo === true),
      mute: kinds.filter((k) => scene.lanes[k]?.mute === true),
    };
    const sectionMuted = new Set(section.overrides?.trackMutes ?? []);
    const spirits: string[] = [];
    for (const kind of kinds) {
      const label = ribbonLabel(kind);
      if (label === null) continue;
      if (!isAudible(mix, kind) || sectionMuted.has(`lane:${kind}`)) continue;
      spirits.push(label);
    }

    const drumsMuted = section.overrides?.drumsOff === true || sectionMuted.has("drums");
    const hasDrums = !drumsMuted && scene.pattern.some((voice) => voice.some((hit) => hit));
    // Only a fixed form name is shown; anything else reads as the letter, so no free text reaches the page.
    const sceneName = isFormSceneName(scene.name) ? scene.name : letter;
    return { ...base, sceneName, sceneLetter: letter, spirits, hasDrums, missingScene: false };
  });
}
