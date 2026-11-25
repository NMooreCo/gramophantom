// The synth desk's handlers: add, remove and change a part, edit a patch's settings, and apply a library
// change. Moved out of SeanceTable unchanged so the wiring can be tested without a DOM.

import { editFactory, libraryOf } from "../../audio/patchLibrary.js";
import type { LibraryEntry } from "../../audio/patchLibrary.js";
import { validatePatch } from "../../audio/patchSchema.js";
import type { Patch } from "../../audio/patchSchema.js";
import { FACTORY_PRESETS } from "../../audio/factoryPresets.js";
import type { SynthPart } from "../../audio/rollNotes.js";
import { MAX_PARTS } from "../../audio/sceneModel.js";
import { say } from "../../components/Announcer.js";
import type { UseProject } from "./useProject.js";
import type { UseScenes } from "./useScenes.js";

export interface UseSynthDeskInput {
  scenes: Pick<UseScenes, "parts" | "setParts">;
  project: Pick<UseProject, "library" | "userLibrary" | "setUserLibrary" | "resolvePatch">;
  /** True when the record has a known key (new parts snap to its scale). */
  hasKey: boolean;
  partIndex: number;
  setSelectedPart: (update: number | ((s: number) => number)) => void;
}

export interface SynthDesk {
  onAddPart(): void;
  onRemovePart(index: number): void;
  onChangePart(index: number, next: SynthPart): void;
  onChangeParams(index: number, params: Record<string, number>): void;
  onLibraryChange(userEntries: LibraryEntry[], selectId: string): void;
}

export function useSynthDesk({ scenes, project, hasKey, partIndex, setSelectedPart }: UseSynthDeskInput): SynthDesk {
  const parts = scenes.parts;
  // The new library first, then the Project's embedded copy, so a part whose Patch was deleted stays playable.
  const resolveIn =
    (user: readonly LibraryEntry[]) =>
    (id: string): Patch | null =>
      libraryOf(user).find((e) => e.id === id)?.patch ?? project.resolvePatch(id);

  const onAddPart = (): void => {
    if (parts.length >= MAX_PARTS) return;
    const preset = FACTORY_PRESETS.find((f) => f.patch.engine === "sampler");
    if (preset === undefined) return;
    const part: SynthPart = {
      patchId: preset.id,
      volume: 80,
      mute: false,
      snapMode: hasKey ? "scale" : "chromatic",
      bars: 1,
      notes: [],
    };
    scenes.setParts([...parts, part]);
    setSelectedPart(parts.length);
    say(`Part ${parts.length + 1} added.`);
  };
  const onRemovePart = (index: number): void => {
    scenes.setParts(parts.filter((_, i) => i !== index));
    setSelectedPart((s) => Math.max(0, s > index ? s - 1 : Math.min(s, parts.length - 2)));
    say(`Part ${index + 1} removed.`);
  };
  const onChangePart = (index: number, next: SynthPart): void => {
    // the-program R17.1: a part that moves to an Upright bass Patch follows the chords unless the user set it.
    const was = parts[index];
    let part = next;
    if (was !== undefined && was.patchId !== next.patchId && next.followChords === was.followChords) {
      const bass = project.resolvePatch(next.patchId)?.engine === "upright-bass";
      part = bass ? { ...next, followChords: true } : (({ followChords: _f, ...rest }) => rest)(next);
    }
    scenes.setParts(parts.map((p, i) => (i === index ? part : p)));
  };
  const onChangeParams = (index: number, params: Record<string, number>): void => {
    const part = parts[index];
    const entry = part === undefined ? undefined : project.library.find((e) => e.id === part.patchId);
    if (part === undefined || entry === undefined) return;
    const edited = validatePatch({ ...entry.patch, params });
    if (!edited.ok) return;
    if (entry.factory) {
      const saved = editFactory(project.userLibrary, entry.id, edited.patch);
      if (saved === null || !saved.ok) return;
      project.setUserLibrary(saved.entries);
      scenes.setParts(
        parts.map((p, i) => (i === index ? { ...p, patchId: saved.id } : p)),
        resolveIn(saved.entries),
      );
      say("Saved your edit as a new patch.");
      return;
    }
    const entries = project.userLibrary.map((e) => (e.id === entry.id ? { ...e, patch: edited.patch } : e));
    project.setUserLibrary(entries);
    scenes.setParts(parts, resolveIn(entries));
  };
  const onLibraryChange = (userEntries: LibraryEntry[], selectId: string): void => {
    project.setUserLibrary(userEntries);
    scenes.setParts(
      parts.map((p, i) => (i === partIndex ? { ...p, patchId: selectId } : p)),
      resolveIn(userEntries),
    );
  };

  return { onAddPart, onRemovePart, onChangePart, onChangeParams, onLibraryChange };
}
