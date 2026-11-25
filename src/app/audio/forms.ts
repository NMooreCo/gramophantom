// The era Forms (the-program R18): Sections and Chords as pure data. No I/O, no clock.
import type { Chord } from "./chords.js";
import { SCENE_SLOTS, isEmptyScene } from "./sceneModel.js";
import type { SceneSlot } from "./sceneModel.js";
import type { Section } from "./songTimeline.js";

export type FormId = "twelve-bar-blues" | "aaba-32" | "verse-chorus";
export const FORM_IDS: readonly FormId[] = ["twelve-bar-blues", "aaba-32", "verse-chorus"];
export const FORM_LABEL: Record<FormId, string> = {
  "twelve-bar-blues": "12-bar blues",
  "aaba-32": "32-bar AABA",
  "verse-chorus": "Verse and chorus",
};

interface FormSection {
  /** The Form's own name for the Section (A, B, verse, chorus); shown in text only, never stored. */
  name: string;
  chords: readonly Chord[];
  scene: "selected" | "next";
}

const A: readonly Chord[] = ["1", "6", "2", "V7", "1", "6", "2", "V7"];
const B: readonly Chord[] = ["4", "4", "1", "1", "2", "2", "V7", "V7"];

export const FORMS: Readonly<Record<FormId, readonly FormSection[]>> = {
  "twelve-bar-blues": [{ name: "blues", chords: ["1", "1", "1", "1", "4", "4", "1", "1", "V7", "4", "1", "V7"], scene: "selected" }],
  "aaba-32": [
    { name: "A", chords: A, scene: "selected" },
    { name: "A", chords: A, scene: "selected" },
    { name: "B", chords: B, scene: "next" },
    { name: "A", chords: A, scene: "selected" },
  ],
  "verse-chorus": [
    { name: "verse", chords: ["1", "4", "V7", "1"], scene: "selected" },
    { name: "chorus", chords: ["4", "1", "V7", "1"], scene: "next" },
  ],
};

export function formBars(form: FormId): number {
  return FORMS[form].reduce((n, s) => n + s.chords.length, 0);
}

export function formNames(form: FormId): string {
  return FORMS[form].map((s) => s.name).join(", ");
}

/** The next non-empty Scene after `selected` (wrapping), or `selected` when there is none (R18.5). */
export function nextScene(selected: number, scenes: readonly SceneSlot[]): number {
  for (let d = 1; d < SCENE_SLOTS; d++) {
    const i = (selected + d) % SCENE_SLOTS;
    const s = scenes[i] ?? null;
    if (s !== null && !isEmptyScene(s)) return i;
  }
  return selected;
}

/** The Sections of a Form: Bars and Chords from the Form, Scenes from the selection. Writes nothing else. */
export function buildForm(form: FormId, selected: number, scenes: readonly SceneSlot[]): Section[] {
  const next = nextScene(selected, scenes);
  return FORMS[form].map((s) => ({
    sceneIndex: s.scene === "next" ? next : selected,
    bars: s.chords.length,
    chords: [...s.chords],
  }));
}
