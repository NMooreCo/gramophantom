// Pure project-state helpers for useProject: no storage, no timers, no DOM.
// They build a fresh Project, restore a loaded one against the Patch library, and keep the
// Project's embedded Patch copies in step with the Patches its Synth_Parts use (R12.4, 12.6, 12.7).

import { FACTORY_PRESETS } from "../audio/factoryPresets";
import { DEFAULT_MIX } from "../audio/deskModel";
import { DEFAULT_ENDS } from "../audio/songEnds";
import { libraryOf, mergeImported, resolvePatch } from "../audio/patchLibrary";
import type { LibraryEntry } from "../audio/patchLibrary";
import type { Patch } from "../audio/patchSchema";
import {
  MAX_TEMPO,
  MIN_TEMPO,
  PROJECT_FORMAT,
  PROJECT_SCHEMA_VERSION,
  embeddedMap,
} from "../audio/projectSchema";
import type { EmbeddedPatch, ProjectFile } from "../audio/projectSchema";
import { SCENE_SLOTS, emptyScene } from "../audio/sceneModel";
import { emptyBank } from "../audio/padBank";
import type { Scene } from "../audio/sceneModel";

/**
 * song-timing R2.13: the Project as the file export and Share send it, with the table's live tempo. The stored
 * Project does not carry the tempo a starter or the tempo control put on the table.
 */
export function projectWithLiveTempo<P extends { tempo: number }>(project: P, tempo: number): P {
  return { ...project, tempo: clampTempo(tempo) };
}

export function clampTempo(tempo: number): number {
  const t = Number.isFinite(tempo) ? Math.round(tempo) : MIN_TEMPO;
  return Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, t));
}

function isFactoryId(id: string): boolean {
  return FACTORY_PRESETS.some((f) => f.id === id);
}

function sameSettings(a: Patch, b: Patch): boolean {
  if (a.engine !== b.engine || a.name !== b.name) return false;
  const ka = Object.keys(a.params);
  const kb = Object.keys(b.params);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b.params, k) && a.params[k] === b.params[k]);
}

/** A fresh Project: one empty "Bank A", Scene A empty, slots B..H empty, no Song, no embedded Patches. */
export function initialProject(recordId: string, tempo: number): ProjectFile {
  const scenes: (Scene | null)[] = [emptyScene("A")];
  while (scenes.length < SCENE_SLOTS) scenes.push(null);
  return {
    format: PROJECT_FORMAT,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    recordId,
    tempo: clampTempo(tempo),
    banks: [emptyBank("b1", "Bank A")],
    scenes,
    song: [],
    patches: [],
    guests: [],
    mix: DEFAULT_MIX,
    intro: DEFAULT_ENDS.intro,
    ending: DEFAULT_ENDS.ending,
  };
}

/** A Patch lookup for a Project: library first, then the Project's embedded copy. */
export function resolverFor(
  project: ProjectFile,
  library: readonly LibraryEntry[],
): (id: string) => Patch | null {
  const embedded = embeddedMap(project);
  return (id) => resolvePatch(id, library, embedded);
}

/**
 * Keep one embedded copy of every non-factory Patch a Synth_Part uses, and drop copies no part uses.
 * The copy is taken from the library when it has the id, else from the Project's existing copy.
 */
export function embedUsed(project: ProjectFile, library: readonly LibraryEntry[]): ProjectFile {
  const existing = embeddedMap(project);
  const seen = new Set<string>();
  const patches: EmbeddedPatch[] = [];
  for (const scene of project.scenes) {
    if (scene === null) continue;
    for (const part of scene.parts) {
      const id = part.patchId;
      if (seen.has(id) || isFactoryId(id)) continue;
      seen.add(id);
      const patch = resolvePatch(id, library, existing);
      if (patch !== null) {
        patches.push({
          id,
          patch: { name: patch.name, engine: patch.engine, params: { ...patch.params }, schemaVersion: 1 },
        });
      }
    }
  }
  return { ...project, patches };
}

export interface Restored {
  project: ProjectFile;
  /** The user entries (no Factory_Presets), with any embedded Patches the library lacked. */
  library: LibraryEntry[];
  /** Embedded id -> library id, only for ids that changed. */
  renamedIds: Record<string, string>;
}

/**
 * Bring a loaded Project into the library. An embedded Patch the library already holds (same id and
 * settings, or identical settings under another id) is reused; any other is added, with a clashing
 * name renamed " 2", " 3". Parts are rewritten so each still points at a Patch with its exact settings.
 */
export function restore(loaded: ProjectFile, userLibrary: readonly LibraryEntry[]): Restored {
  let user: LibraryEntry[] = userLibrary.filter((e) => !e.factory);
  const renamedIds: Record<string, string> = {};

  for (const emb of loaded.patches) {
    if (isFactoryId(emb.id)) continue;
    const full = libraryOf(user);
    const same = full.find((e) => sameSettings(e.patch, emb.patch));
    if (same !== undefined) {
      if (same.id !== emb.id) renamedIds[emb.id] = same.id;
      continue;
    }
    const byId = full.find((e) => e.id === emb.id);
    const merged = mergeImported(user, [emb.patch]);
    const added = merged.entries.find((e) => !user.some((u) => u.id === e.id));
    user = merged.entries;
    if (added === undefined) continue;
    if (byId !== undefined || added.id !== emb.id) renamedIds[emb.id] = added.id;
  }

  const hasRenames = Object.keys(renamedIds).length > 0;
  const scenes = hasRenames
    ? loaded.scenes.map((s) =>
        s === null
          ? null
          : {
              ...s,
              parts: s.parts.map((p) => {
                const to = renamedIds[p.patchId];
                return to === undefined ? p : { ...p, patchId: to };
              }),
            },
      )
    : loaded.scenes;

  const project = embedUsed({ ...loaded, scenes }, libraryOf(user));
  return { project, library: user, renamedIds };
}
