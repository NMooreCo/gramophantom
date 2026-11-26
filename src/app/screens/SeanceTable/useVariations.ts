// Glue for Scene Variations: "Write a variation", "Another" and "Vary the repeats". The Variation_Module and the
// Repeat_Pass planner are pure; this hook reads the Project, writes Scene_Slots and the Song through the Project's
// setters (the autosave then embeds any new Patch the way it does for any part), keeps the panel's page state and
// its own single-level Variation_Undo. It does not touch useScenes' Undo, the Bounce, the Mix or any render code.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { emptyScene, firstEmptySlot, isEmptyScene, SCENE_LETTERS, SCENE_SLOTS } from "../../audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../audio/sceneModel.js";
import type { LibraryEntry } from "../../audio/patchLibrary.js";
import type { RecordKey } from "../../audio/recordKey.js";
import type { Song } from "../../audio/songTimeline.js";
import {
  anotherSeed,
  ASPECTS,
  firstSeed,
  nextVariationName,
  planRepeatPass,
  repeatedSections,
  repeatFreeSlots,
  writeVariation,
} from "../../audio/variation.js";
import type { Aspect, Strength, VariationInput } from "../../audio/variation.js";
import { say } from "../../components/Announcer.js";
import type { UseProject } from "./useProject.js";
import type { UseScenes } from "./useScenes.js";

export const FULL_REASON = "All 8 scenes are in use. Clear or delete one to make room.";
export const EMPTY_SOURCE_REASON = "This scene is empty. There is nothing to vary.";
export const SUBTLE_DRUMS_REASON = "Subtle keeps the rhythm, so it can't change the drums. Choose Clear or Bold.";
export const NO_CHANGE_MESSAGE = "Nothing to change with these choices. Tick more, or choose a stronger Strength.";
export const ANOTHER_EDITED_REASON = "Another works on a variation you have not edited yet.";
export const NO_REPEATS_REASON = "No scene repeats in this song.";
export const WRITE_FAILED_MESSAGE = "The variation could not be written.";
export const ANOTHER_FAILED_MESSAGE = "The variation could not be re-rolled.";
export const REPEAT_FAILED_MESSAGE = "The repeats could not be varied.";

const ALL_ASPECTS: ReadonlySet<Aspect> = new Set(ASPECTS);
const letterOf = (i: number): string => SCENE_LETTERS[i] ?? "?";

/** What "Another" works on: the Variation just written and the Source_Scene it came from. */
interface LastWritten {
  sceneIndex: number;
  sourceIndex: number;
  seed: number;
  pressCount: number;
  fingerprint: string;
  sourceFingerprint: string;
}

interface PanelState {
  last: LastWritten | null;
  aspects: ReadonlySet<Aspect>;
  strength: Strength;
}

export type VariationUndo =
  | {
      kind: "scene";
      sceneIndex: number;
      before: SceneSlot;
      /** The Scene to put back on the table after the undo. */
      selectIndex: number;
      /** The page state as it was before the action. */
      panel: PanelState;
      label: string;
    }
  | { kind: "repeat"; scenes: readonly SceneSlot[]; song: Song; label: string };

export interface UseVariationsInput {
  scenes: UseScenes;
  project: UseProject;
  recordId: string;
  /** The record's key, or null (the Variation_Module then uses C major). */
  recordKey: RecordKey | null;
  /** Moves focus to the Scene's tab. The DOM ref lives with the panel (task 3.1). */
  focusSceneTab?: (index: number) => void;
  /** Defaults to the shared Live_Region. */
  announce?: (message: string) => void;
}

export interface UseVariations {
  aspects: ReadonlySet<Aspect>;
  setAspects(next: ReadonlySet<Aspect>): void;
  strength: Strength;
  setStrength(next: Strength): void;
  /** "Scene A" or "Scene A, Verse": names the Source_Scene for accessible names. */
  sourceLabel: string;
  writeDisabledReason: string;
  onWrite(): void;
  canAnother: boolean;
  anotherDisabledReason: string;
  onAnother(): void;
  repeatDisabledReason: string;
  onRepeatPass(): void;
  /** A refusal or failure from the last action, or "". Cleared by the next action. */
  notice: string;
  canUndo: boolean;
  undoLabel: string;
  onUndo(): void;
}

const scenesEqual = (a: SceneSlot, b: string): boolean => JSON.stringify(a) === b;

export function useVariations(input: UseVariationsInput): UseVariations {
  const { scenes, project, recordId, recordKey } = input;
  const say_ = input.announce ?? say;
  const announceRef = useRef(say_);
  announceRef.current = say_;
  const focusRef = useRef(input.focusSceneTab);
  focusRef.current = input.focusSceneTab;

  const [panel, setPanelState] = useState<PanelState>({ last: null, aspects: ALL_ASPECTS, strength: "clear" });
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const setPanel = (next: PanelState): void => {
    panelRef.current = next;
    setPanelState(next);
  };
  const [undo, setUndoState] = useState<VariationUndo | null>(null);
  const undoRef = useRef(undo);
  undoRef.current = undo;
  const setUndo = (next: VariationUndo | null): void => {
    undoRef.current = next;
    setUndoState(next);
  };
  const [notice, setNotice] = useState("");
  /** Variations written this Visit, for the first Seed. */
  const visitCounter = useRef(0);

  // The slots as the latest write left them, so two presses before a render still see the first one.
  const slotsRef = useRef<readonly SceneSlot[]>(scenes.slots);
  slotsRef.current = scenes.slots;
  const songRef = useRef(project.song);
  songRef.current = project.song;

  // An import or a song switch ends the Variation_Undo and the "Another" record.
  const loadId = project.loadId;
  const firstLoad = useRef(true);
  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      return;
    }
    setUndo(null);
    setPanel({ ...panelRef.current, last: null });
    setNotice("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadId]);

  // The Sound pool: the library plus any Patch the Project holds only as an embedded copy, so those can be swapped.
  const projectLibrary = project.library;
  const currentProject = project.currentProject;
  const library = useMemo<readonly LibraryEntry[]>(() => {
    const have = new Set(projectLibrary.map((e) => e.id));
    const extra: LibraryEntry[] = [];
    for (const e of currentProject().patches) {
      if (have.has(e.id)) continue;
      have.add(e.id);
      extra.push({ id: e.id, patch: e.patch, factory: false });
    }
    return extra.length === 0 ? projectLibrary : [...projectLibrary, ...extra];
    // The embedded copies change with the Scenes, so re-read them when the Scenes change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectLibrary, currentProject, scenes.slots]);
  const libraryRef = useRef(library);
  libraryRef.current = library;

  const banksRef = useRef(project.banks);
  banksRef.current = project.banks;
  const keyRef = useRef(recordKey);
  keyRef.current = recordKey;

  const setScenes = project.setScenes;
  const writeSlot = useCallback(
    (index: number, slot: SceneSlot): void => {
      const base = [...slotsRef.current];
      while (base.length < SCENE_SLOTS) base.push(null);
      base[index] = slot;
      slotsRef.current = base;
      setScenes((prev) => {
        const next = [...prev];
        while (next.length < SCENE_SLOTS) next.push(null);
        next[index] = slot;
        return next;
      });
    },
    [setScenes],
  );

  const slots = scenes.slots;
  const selected = scenes.selected;
  const source = slots[selected] ?? null;
  const sourceEmpty = source === null || isEmptyScene(source);
  const sourceLabel = (() => {
    const letter = `Scene ${letterOf(selected)}`;
    return source !== null && source.name !== letterOf(selected) ? `${letter}, ${source.name}` : letter;
  })();

  const writeDisabledReason = (() => {
    if (firstEmptySlot(slots) === -1) return FULL_REASON;
    if (sourceEmpty) return EMPTY_SOURCE_REASON;
    if (panel.strength === "subtle" && panel.aspects.size === 1 && panel.aspects.has("drums")) return SUBTLE_DRUMS_REASON;
    return "";
  })();

  const canAnother = (() => {
    const l = panel.last;
    if (l === null) return false;
    return scenesEqual(slots[l.sceneIndex] ?? null, l.fingerprint) && scenesEqual(slots[l.sourceIndex] ?? null, l.sourceFingerprint);
  })();
  const anotherDisabledReason = panel.last !== null && !canAnother ? ANOTHER_EDITED_REASON : "";

  const repeats = repeatedSections(project.song);
  const repeatDisabledReason = (() => {
    if (repeats.length === 0) return NO_REPEATS_REASON;
    if (repeatFreeSlots(slots, project.song).length === 0) return FULL_REASON;
    return "";
  })();

  const inputFor = (seed: number): VariationInput => ({
    seed,
    aspects: panelRef.current.aspects,
    strength: panelRef.current.strength,
    key: keyRef.current,
    banks: banksRef.current,
    library: libraryRef.current,
  });

  const finish = (message: string): void => {
    announceRef.current(message);
  };

  const onWrite = (): void => {
    setNotice("");
    if (writeDisabledReason !== "") return;
    const cur = slotsRef.current;
    const from = selected;
    const src = cur[from] ?? null;
    const target = firstEmptySlot(cur);
    if (src === null || target < 0) return;
    try {
      const seed = firstSeed(src, recordId, visitCounter.current);
      const outcome = writeVariation(src, inputFor(seed));
      if (!outcome.ok) {
        setNotice(NO_CHANGE_MESSAGE);
        finish(NO_CHANGE_MESSAGE);
        return;
      }
      const name = nextVariationName(
        src,
        cur.flatMap((s) => (s === null ? [] : [s.name])),
      );
      const scene: Scene = { ...outcome.scene, name };
      const before = cur[target] ?? null;
      const prevPanel = panelRef.current;
      visitCounter.current += 1;
      writeSlot(target, scene);
      setUndo({ kind: "scene", sceneIndex: target, before, selectIndex: from, panel: prevPanel, label: "write" });
      setPanel({
        ...prevPanel,
        last: {
          sceneIndex: target,
          sourceIndex: from,
          seed,
          pressCount: 0,
          fingerprint: JSON.stringify(scene),
          sourceFingerprint: JSON.stringify(src),
        },
      });
      scenes.applyNow(scene, target);
      focusRef.current?.(target);
      finish(`${name} written into scene ${letterOf(target)} from scene ${letterOf(from)}. Undo is available.`);
    } catch {
      setNotice(WRITE_FAILED_MESSAGE);
      finish(WRITE_FAILED_MESSAGE);
    }
  };

  const onAnother = (): void => {
    setNotice("");
    const l = panelRef.current.last;
    if (l === null || !canAnother) return;
    const cur = slotsRef.current;
    const src = cur[l.sourceIndex] ?? null;
    const old = cur[l.sceneIndex] ?? null;
    if (src === null || old === null) return;
    try {
      const pressCount = l.pressCount + 1;
      const seed = anotherSeed(l.seed, pressCount);
      const outcome = writeVariation(src, inputFor(seed));
      if (!outcome.ok) {
        setNotice(NO_CHANGE_MESSAGE);
        finish(NO_CHANGE_MESSAGE);
        return;
      }
      const scene: Scene = { ...outcome.scene, name: old.name };
      const prevPanel = panelRef.current;
      writeSlot(l.sceneIndex, scene);
      setUndo({ kind: "scene", sceneIndex: l.sceneIndex, before: old, selectIndex: l.sceneIndex, panel: prevPanel, label: "another" });
      setPanel({ ...prevPanel, last: { ...l, seed, pressCount, fingerprint: JSON.stringify(scene) } });
      scenes.applyNow(scene, l.sceneIndex);
      focusRef.current?.(l.sceneIndex);
      finish(`${scene.name} re-rolled in scene ${letterOf(l.sceneIndex)}. Undo is available.`);
    } catch {
      setNotice(ANOTHER_FAILED_MESSAGE);
      finish(ANOTHER_FAILED_MESSAGE);
    }
  };

  const onRepeatPass = (): void => {
    setNotice("");
    if (repeatDisabledReason !== "") return;
    const cur = slotsRef.current;
    const song = songRef.current;
    try {
      const plan = planRepeatPass(
        cur,
        song,
        { aspects: panelRef.current.aspects, key: keyRef.current, banks: banksRef.current, library: libraryRef.current },
        recordId,
      );
      if (plan.varied === 0) {
        setNotice(NO_CHANGE_MESSAGE);
        finish(NO_CHANGE_MESSAGE);
        return;
      }
      const before = [...cur];
      while (before.length < SCENE_SLOTS) before.push(null);
      setUndo({ kind: "repeat", scenes: before, song: [...song], label: "repeat pass" });
      slotsRef.current = plan.slots;
      songRef.current = plan.song;
      // Only the slots that were empty change; apply them over the latest state so a concurrent edit survives.
      const written = new Set(plan.written);
      setScenes((prev) => {
        const next = [...prev];
        while (next.length < SCENE_SLOTS) next.push(null);
        for (const i of written) next[i] = plan.slots[i] ?? null;
        return next;
      });
      project.setSong([...plan.song]);
      const verb = plan.varied === 1 ? "repeat" : "repeats";
      finish(
        plan.varied < plan.repeats
          ? `Varied ${plan.varied} of ${plan.repeats} repeats. No free scenes left. Undo is available.`
          : `Varied ${plan.varied} ${verb}. Undo is available.`,
      );
    } catch {
      setNotice(REPEAT_FAILED_MESSAGE);
      finish(REPEAT_FAILED_MESSAGE);
    }
  };

  const onUndo = (): void => {
    const u = undoRef.current;
    if (u === null) return;
    setNotice("");
    try {
      setUndo(null);
      if (u.kind === "repeat") {
        const restore = [...u.scenes];
        slotsRef.current = restore;
        songRef.current = u.song;
        setScenes(restore);
        project.setSong([...u.song]);
        finish("Undid the repeat pass. Your scenes and song are back.");
        return;
      }
      writeSlot(u.sceneIndex, u.before);
      setPanel(u.panel);
      const back = u.selectIndex === u.sceneIndex ? u.before : (slotsRef.current[u.selectIndex] ?? null);
      scenes.applyNow(back ?? emptyScene(letterOf(u.selectIndex)), u.selectIndex);
      focusRef.current?.(u.selectIndex);
      finish(
        u.label === "another"
          ? `Undid another of scene ${letterOf(u.sceneIndex)}. The earlier variation is back.`
          : `Undid the variation. Scene ${letterOf(u.sceneIndex)} is empty again.`,
      );
    } catch {
      setNotice(WRITE_FAILED_MESSAGE);
      finish("The undo failed.");
    }
  };

  return {
    aspects: panel.aspects,
    setAspects: (next) => setPanel({ ...panelRef.current, aspects: new Set(next) }),
    strength: panel.strength,
    setStrength: (next) => setPanel({ ...panelRef.current, strength: next }),
    sourceLabel,
    writeDisabledReason,
    onWrite,
    canAnother,
    anotherDisabledReason,
    onAnother,
    repeatDisabledReason,
    onRepeatPass,
    notice,
    canUndo: undo !== null,
    undoLabel: undo === null ? "" : undo.label,
    onUndo,
  };
}
