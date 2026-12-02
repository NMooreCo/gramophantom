// Connects the Scene strip to the table: keeps the selected Scene's snapshot in step with what the user
// does to the table, applies a Scene when a tab is chosen, and runs Duplicate, Rename, Clear, Delete and Undo.
// The engine is reached only through `table.sceneTable` and the Scene applier.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  clearScene,
  duplicateScene,
  emptyScene,
  isEmptyScene,
  renameScene,
  SCENE_LETTERS,
  SCENE_SLOTS,
  snapshotScene,
} from "../../audio/sceneModel.js";
import type { LaneSceneState, Scene, SceneSlot } from "../../audio/sceneModel.js";
import type { DeskMix } from "../../audio/deskModel.js";
import { endingSummary, introSummary } from "../../audio/songEnds.js";
import type { Ending, Intro } from "../../audio/songEnds.js";
import { emptyPadStepRow } from "../../audio/padStepRow.js";
import type { PadStepRow } from "../../audio/padStepRow.js";
import type { SynthPart } from "../../audio/rollNotes.js";
import type { Patch } from "../../audio/patchSchema.js";
import type { Starter } from "../../audio/starter.js";
import { totalBars } from "../../audio/songTimeline.js";
import type { Song } from "../../audio/songTimeline.js";
import { say } from "../../components/Announcer.js";
import { createSceneApplier } from "../../engine/sceneApplier.js";
import type { SceneApplier } from "../../engine/sceneApplier.js";
import type { TableState } from "../../engine/tableCore.js";
import type { DuplicateOutcome, RenameOutcome } from "./SceneStrip.js";
import type { UsePhrase } from "./usePhrase.js";
import type { UseProject } from "./useProject.js";
import type { PadBank } from "../../audio/padBank.js";
import type { UseTable } from "./useTable.js";

const EMPTY_ROW: PadStepRow = emptyPadStepRow();
const EMPTY_PARTS: readonly SynthPart[] = [];

export type UndoKind = "clear" | "duplicate" | "delete";
/** The one Undo slot: a single Scene as it was, or every Scene and the Song as they were before a starter. */
type UndoSlot =
  | { kind: "scene"; sceneIndex: number; before: SceneSlot; action: UndoKind }
  | {
      kind: "project";
      scenes: readonly SceneSlot[];
      song: Song;
      banks?: readonly PadBank[] | undefined;
      /** Set by a starter: the session tempo and Mix as they were, put back by Undo. */
      tempo?: number | undefined;
      mix?: DeskMix | undefined;
      label?: string;
    }
  | { kind: "mix"; mix: DeskMix; label: string };

const letterOf = (i: number): string => SCENE_LETTERS[i] ?? "?";
const titleOf = (i: number, slot: SceneSlot): string =>
  slot !== null && slot.name !== letterOf(i) ? `${letterOf(i)}, ${slot.name}` : letterOf(i);

function lanesOfState(state: TableState): Record<string, LaneSceneState> {
  const out: Record<string, LaneSceneState> = {};
  for (const t of state.tracks) {
    out[t.kind] = { mute: state.mix.mute.includes(t.kind), solo: state.mix.solo.includes(t.kind), locked: t.locked };
  }
  return out;
}

function keyOf(state: TableState): string {
  return JSON.stringify([lanesOfState(state), state.phrase, state.pattern]);
}

function snapshotOf(name: string, prev: Scene, state: TableState): Scene {
  const p = state.phrase;
  return snapshotScene(
    name,
    lanesOfState(state),
    p === null ? null : { kind: p.kind, start: p.start, end: p.end },
    state.pattern,
    prev.padSteps,
    prev.parts,
  );
}

export interface UseScenesInput {
  table: UseTable;
  phrase: UsePhrase;
  project: UseProject;
  laneKinds: readonly string[];
  withheldKinds: readonly string[];
  /**
   * Asked when a tab is chosen. While a Song plays it applies the Scene live for the rest of the Section
   * and answers true; otherwise it answers false and the normal apply runs.
   */
  songOverride?: (index: number) => boolean;
  /**
   * song-shelf: true until the user first acts after a load or a song switch. The table's own snapshot of
   * the selected Scene in that time is set quietly, so it is not saved as a change.
   */
  settling?: () => boolean;
}

export interface UseScenes {
  /** Applies a Scene at once (or on audio time `atTime`) and shows its tab as selected, without the pending step. */
  applyNow(scene: Scene, index: number, atTime?: number): void;
  slots: readonly SceneSlot[];
  selected: number;
  pending: number | null;
  canUndo: boolean;
  undoLabel: string;
  onSelect(index: number): void;
  onDuplicate(): DuplicateOutcome;
  onDuplicateInto(index: number): void;
  onRename(name: string): RenameOutcome;
  onClear(): void;
  onDelete(): void;
  onUndo(): void;
  /** the-program R18.8: keeps the Scenes, Song and banks as they are now as the single Undo, labelled `label`. */
  keepSongUndo(label: string): void;
  /**
   * mixing-desk R9.15: keeps `prev`, the whole Mix as it was before a completed desk gesture, as the single Undo,
   * labelled `label`. Replaces any earlier Undo. Undo then restores that Mix, saves it and updates the live graph.
   */
  keepMixUndo(prev: DeskMix, label: string): void;
  /**
   * Replaces Scenes A to D and the Song with the starter, keeping the earlier Scenes and Song as the one Undo,
   * selects Scene A and announces it. Starts no audio.
   */
  applyStarter(starter: Starter): void;
  /**
   * song-endings R12.1, 12.10: sets the Intro or the Ending of the Active_Song. It saves through the same path as any
   * other Song edit and announces the choice, for example "Ending: Hold, 2 beats".
   */
  setIntro(intro: Intro): void;
  setEnding(ending: Ending): void;
  /** The selected Scene's Pad_Step_Row. */
  padSteps: PadStepRow;
  /** Writes the row into the selected Scene and the engine. */
  setPadSteps(row: PadStepRow): void;
  /** The selected Scene's synth parts. */
  parts: readonly SynthPart[];
  /** Writes the parts into the selected Scene and the engine. `resolve` defaults to the Project's resolver. */
  setParts(parts: readonly SynthPart[], resolve?: (id: string) => Patch | null): void;
}

export function useScenes(input: UseScenesInput): UseScenes {
  const { table, phrase, project, laneKinds, withheldKinds } = input;
  const songOverrideRef = useRef(input.songOverride);
  songOverrideRef.current = input.songOverride;
  const settlingRef = useRef(input.settling);
  settlingRef.current = input.settling;
  const { scenes, setScenes, selectedScene, setSelectedScene, resolvePatch, song, setSong } = project;
  const songRef = useRef(song);
  songRef.current = song;
  const banksRef = useRef<readonly PadBank[]>(project.banks ?? []);
  banksRef.current = project.banks ?? [];

  const scenesRef = useRef(scenes);
  scenesRef.current = scenes;
  const selectedRef = useRef(selectedScene);
  selectedRef.current = selectedScene;
  const phraseRef = useRef(phrase);
  phraseRef.current = phrase;
  const resolveRef = useRef(resolvePatch);
  resolveRef.current = resolvePatch;
  const tableRef = useRef(table);
  tableRef.current = table;

  /** True from choosing a Scene until it has landed on the table, so its partial states are not saved over it. */
  const applying = useRef(false);
  const started = useRef(false);
  const lastKey = useRef<string | null>(null);

  const sceneTable = table.sceneTable;
  const kindsKey = `${laneKinds.join("|")}#${withheldKinds.join("|")}`;

  const applier = useMemo<SceneApplier>(() => {
    const finish = (): void => {
      applying.current = false;
      const s = sceneTable.getState();
      lastKey.current = keyOf(s);
      phraseRef.current.adopt(s.phrase === null ? null : { kind: s.phrase.kind, start: s.phrase.start, end: s.phrase.end });
    };
    const made = createSceneApplier({
      // The last call of an apply is resetSynthSequence: it marks the Scene as landed.
      table: {
        ...sceneTable,
        resetSynthSequence: (at) => {
          sceneTable.resetSynthSequence(at);
          finish();
        },
      },
      laneKinds,
      withheldKinds,
      resolvePatch: (id) => resolveRef.current(id),
      getDuration: (kind) => tableRef.current.getBuffers().get(kind)?.duration ?? null,
      announce: say,
    });
    return made;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneTable, kindsKey]);

  useEffect(() => () => applier.cancel(), [applier]);

  const pending = useSyncExternalStore(applier.subscribe, applier.pending, applier.pending);

  const writeSlot = useCallback(
    (index: number, slot: SceneSlot): void => {
      setScenes((prev) => {
        const next = [...prev];
        while (next.length < SCENE_SLOTS) next.push(null);
        next[index] = slot;
        return next;
      });
    },
    [setScenes],
  );

  const slotAt = (i: number): SceneSlot => scenesRef.current[i] ?? null;

  const applyScene = useCallback(
    (scene: Scene, index: number): void => {
      applying.current = true;
      applier.apply(scene, index);
    },
    [applier],
  );

  // The song player's apply: the Scene lands now (or on the boundary time) and its tab shows as selected.
  const applyNow = useCallback(
    (scene: Scene, index: number, atTime?: number): void => {
      applying.current = true;
      selectedRef.current = index;
      setSelectedScene(index);
      applier.applyNow(scene, atTime);
    },
    [applier, setSelectedScene],
  );

  // The first time the engine is ready and every lane has settled: a saved Scene goes onto the table; a fresh
  // project's Scene A becomes a snapshot of the table as it is.
  useEffect(() => {
    if (started.current || table.status !== "ready") return;
    if (table.state.tracks.some((t) => t.status === "loading")) return;
    started.current = true;
    const slot = slotAt(selectedRef.current);
    if (slot !== null && !isEmptyScene(slot)) applyScene(slot, selectedRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table.status, table.state]);

  // Keep the selected Scene's snapshot in step with the table.
  useEffect(() => {
    if (!started.current || applying.current || table.status !== "ready") return;
    const state = table.state;
    const key = keyOf(state);
    if (key === lastKey.current) return;
    lastKey.current = key;
    const index = selectedRef.current;
    const quiet = settlingRef.current?.() === true && project.setScenesQuietly !== undefined;
    (quiet ? (project.setScenesQuietly as typeof setScenes) : setScenes)((prev) => {
      const cur = prev[index] ?? null;
      const next = [...prev];
      while (next.length < SCENE_SLOTS) next.push(null);
      next[index] = snapshotOf(cur?.name ?? letterOf(index), cur ?? emptyScene(letterOf(index)), state);
      return next;
    });
  }, [table.state, table.status, setScenes]);

  // Playback stopped while a Scene was waiting for a bar: put it on the table now.
  useEffect(() => {
    if (table.state.playing || applier.pending() === null) return;
    applier.cancel();
    const i = selectedRef.current;
    const slot = slotAt(i);
    if (slot !== null) applyScene(slot, i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table.state.playing, applier]);

  const [undo, setUndo] = useState<UndoSlot | null>(null);

  // A Mix Undo belongs to the song it was made in: an import or a song switch drops it (R1.8).
  const loadId = project.loadId;
  useEffect(() => {
    setUndo((u) => (u !== null && u.kind === "mix" ? null : u));
  }, [loadId]);

  const selectedPadSteps = (scenes[selectedScene] ?? null)?.padSteps ?? EMPTY_ROW;

  const setPadSteps = useCallback(
    (row: PadStepRow): void => {
      const index = selectedRef.current;
      const copy = [...row];
      setScenes((prev) => {
        const next = [...prev];
        while (next.length < SCENE_SLOTS) next.push(null);
        const cur = next[index] ?? emptyScene(letterOf(index));
        next[index] = { ...cur, padSteps: copy };
        return next;
      });
      tableRef.current.setPadSteps(copy);
    },
    [setScenes],
  );

  const selectedParts = (scenes[selectedScene] ?? null)?.parts ?? EMPTY_PARTS;

  const setParts = useCallback(
    (parts: readonly SynthPart[], resolve?: (id: string) => Patch | null): void => {
      const index = selectedRef.current;
      const copy = parts.map((p) => ({ ...p, notes: p.notes.map((n) => ({ ...n })) }));
      setScenes((prev) => {
        const next = [...prev];
        while (next.length < SCENE_SLOTS) next.push(null);
        const cur = next[index] ?? emptyScene(letterOf(index));
        next[index] = { ...cur, parts: copy };
        return next;
      });
      tableRef.current.setSynthParts(copy, resolve ?? ((id) => resolveRef.current(id)));
    },
    [setScenes],
  );

  const onSelect = (index: number): void => {
    if (index === selectedRef.current || index < 0 || index >= SCENE_SLOTS) return;
    let scene = slotAt(index);
    if (scene === null) {
      scene = emptyScene(letterOf(index));
      writeSlot(index, scene);
    }
    selectedRef.current = index;
    setSelectedScene(index);
    if (songOverrideRef.current?.(index) === true) {
      say(`Scene ${titleOf(index, scene)} now, until the next section.`);
      return;
    }
    applyScene(scene, index);
    say(
      table.state.playing
        ? `Scene ${titleOf(index, scene)} will start at the next bar.`
        : `Scene ${titleOf(index, scene)}.`,
    );
  };

  const onDuplicate = (): DuplicateOutcome => {
    const from = selectedRef.current;
    const cur = slotAt(from);
    if (cur === null) return "done";
    let target = -1;
    for (let i = 0; i < SCENE_SLOTS; i++) {
      if (i === from) continue;
      const s = slotAt(i);
      if (s === null || isEmptyScene(s)) {
        target = i;
        break;
      }
    }
    if (target < 0) return "full";
    writeSlot(target, duplicateScene(cur));
    say(`Scene ${titleOf(from, cur)} copied into scene ${letterOf(target)}.`);
    return "done";
  };

  const onDuplicateInto = (index: number): void => {
    const from = selectedRef.current;
    const cur = slotAt(from);
    if (cur === null || index === from) {
      say("Choose a different scene to copy over.");
      return;
    }
    const before = slotAt(index);
    writeSlot(index, duplicateScene(cur));
    setUndo({ kind: "scene", sceneIndex: index, before, action: "duplicate" });
    say(`Scene ${letterOf(from)} copied over scene ${letterOf(index)}. Undo is available.`);
  };

  const onRename = (name: string): RenameOutcome => {
    const i = selectedRef.current;
    const cur = slotAt(i) ?? emptyScene(letterOf(i));
    const result = renameScene(cur, name);
    if (!result.ok) return { ok: false, reason: result.reason };
    writeSlot(i, result.scene);
    say(`Scene ${letterOf(i)} renamed to ${result.scene.name}.`);
    return { ok: true };
  };

  const onClear = (): void => {
    const i = selectedRef.current;
    const cur = slotAt(i);
    if (cur === null) return;
    const cleared = clearScene(cur);
    writeSlot(i, cleared);
    setUndo({ kind: "scene", sceneIndex: i, before: cur, action: "clear" });
    applyScene(cleared, i);
    say(`Scene ${titleOf(i, cur)} cleared. Undo is available.`);
  };

  const onDelete = (): void => {
    const i = selectedRef.current;
    const cur = slotAt(i);
    if (cur === null) return;
    let other = -1;
    for (let k = 0; k < SCENE_SLOTS; k++) {
      if (k !== i && slotAt(k) !== null) {
        other = k;
        break;
      }
    }
    if (other < 0) {
      // The only scene cannot go; deleting it clears it.
      onClear();
      return;
    }
    const next = slotAt(other) as Scene;
    writeSlot(i, null);
    setUndo({ kind: "scene", sceneIndex: i, before: cur, action: "delete" });
    selectedRef.current = other;
    setSelectedScene(other);
    applyScene(next, other);
    say(`Scene ${titleOf(i, cur)} deleted. Scene ${titleOf(other, next)} is on the table. Undo is available.`);
  };

  const onUndo = (): void => {
    if (undo === null) return;
    setUndo(null);
    if (undo.kind === "mix") {
      // The whole previous Mix comes back. The autosave saves it; useDesk applies it to the live graph.
      project.setMix?.(undo.mix);
      say(`Undid ${undo.label}. Your mix is back.`);
      return;
    }
    if (undo.kind === "project") {
      setScenes([...undo.scenes]);
      setSong([...undo.song]);
      if (undo.banks !== undefined) project.setBanks?.([...undo.banks]);
      if (undo.tempo !== undefined) tableRef.current.setTempo(undo.tempo);
      if (undo.mix !== undefined) project.setMix?.(undo.mix);
      const i = selectedRef.current;
      const restored = undo.scenes[i] ?? null;
      applyScene(restored ?? emptyScene(letterOf(i)), i);
      say(undo.label === undefined ? "Undid the starter. Your scenes and song are back." : `Undid the ${undo.label}. Your song is back.`);
      return;
    }
    const { sceneIndex: index, before, action } = undo;
    writeSlot(index, before);
    if (index === selectedRef.current && before !== null) applyScene(before, index);
    say(`Undid ${action} of scene ${letterOf(index)}.`);
  };

  const setIntro = (intro: Intro): void => {
    project.setIntro(intro);
    say(`Intro: ${introSummary(intro, project.tempo).text}`);
  };
  const setEnding = (ending: Ending): void => {
    project.setEnding(ending);
    say(`Ending: ${endingSummary(ending, project.tempo).text}`);
  };
  const applyStarter = (starter: Starter): void => {
    // first-visit R1.5: only say "Undo" when there is something to restore.
    const hadContent = scenesRef.current.some((s) => s !== null && !isEmptyScene(s)) || songRef.current.length > 0;
    // The earlier Scenes and Song become the one Undo, replacing any earlier one.
    setUndo({
      kind: "project",
      scenes: [...scenesRef.current],
      song: [...songRef.current],
      banks: [...banksRef.current],
      tempo: tableRef.current.state.tempo,
      mix: project.mix,
    });
    // better-songs R3.2, R5.3: the starter's tempo goes through the tempo control's own path, and its Mix replaces the desk Mix.
    tableRef.current.setTempo(starter.tempo);
    project.setMix?.(starter.mix);
    const next: SceneSlot[] = [...scenesRef.current];
    while (next.length < SCENE_SLOTS) next.push(null);
    starter.scenes.forEach((scene, i) => {
      next[i] = scene;
    });
    setScenes(next);
    setSong([...starter.song]);
    project.setBanks?.([...starter.banks]);
    const first = starter.scenes[0] ?? emptyScene(letterOf(0));
    if (tableRef.current.state.playing) {
      selectedRef.current = 0;
      setSelectedScene(0);
      applyScene(first, 0);
    } else {
      applyNow(first, 0);
    }
    const bars = totalBars(starter.song);
    say(
      `Starter summoned: ${starter.scenes.length} scenes, ${bars} bars, ${Math.round(starter.tempo)} BPM${hadContent ? ". Press Undo to restore your song." : ""}`,
    );
  };

  return {
    applyNow,
    slots: scenes,
    selected: selectedScene,
    pending,
    canUndo: undo !== null,
    undoLabel:
      undo === null ? "" : undo.kind === "mix" ? undo.label : undo.kind === "project" ? (undo.label ?? "starter") : undo.action,
    keepMixUndo: (prev: DeskMix, label: string) => setUndo({ kind: "mix", mix: prev, label }),
    keepSongUndo: (label: string) =>
      setUndo({ kind: "project", scenes: [...scenesRef.current], song: [...songRef.current], banks: [...banksRef.current], label }),
    onSelect,
    onDuplicate,
    onDuplicateInto,
    onRename,
    onClear,
    onDelete,
    onUndo,
    applyStarter,
    setIntro,
    setEnding,
    padSteps: selectedPadSteps,
    setPadSteps,
    parts: selectedParts,
    setParts,
  };
}
