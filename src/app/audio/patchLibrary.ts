// The Patch library: pure functions over a list of entries (Requirements 7.1, 7.3, 7.4, 7.5, 7.9, 12.6, 12.7).
// No I/O, no clock, no randomness: new ids come from the existing ids.

import { FACTORY_PRESETS } from "./factoryPresets.js";
import { PATCH_NAME_MAX, duplicatePatchName } from "./patchSchema.js";
import type { Patch } from "./patchSchema.js";

export interface LibraryEntry {
  id: string;
  patch: Patch;
  factory: boolean;
}

/** A Scene as far as usage lookup cares (sceneModel.ts is a separate module). */
export interface UsageScene {
  name: string;
  parts: ReadonlyArray<{ patchId: string }>;
}

export interface SceneUsage {
  index: number;
  name: string;
}

export type SaveResult =
  | { ok: true; entries: LibraryEntry[]; id: string }
  | { ok: false; reason: "clash"; existingId: string }
  | { ok: false; reason: "preset-name"; existingId: string };

export type DeleteResult =
  | { ok: true; entries: LibraryEntry[] }
  | { ok: false; reason: "factory" | "not-found" };

export interface MergeResult {
  entries: LibraryEntry[];
  added: number;
  skipped: number;
  renamed: number;
}

function clonePatch(p: Patch): Patch {
  return { name: p.name, engine: p.engine, params: { ...p.params }, schemaVersion: 1 };
}

function sameSettings(a: Patch, b: Patch): boolean {
  if (a.engine !== b.engine || a.name !== b.name) return false;
  const ka = Object.keys(a.params);
  const kb = Object.keys(b.params);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b.params, k) && a.params[k] === b.params[k]);
}

function factoryEntries(): LibraryEntry[] {
  return FACTORY_PRESETS.map((f) => ({ id: f.id, patch: clonePatch(f.patch), factory: true }));
}

/** Factory_Presets first and marked, then the user's entries. */
export function libraryOf(userEntries: readonly LibraryEntry[]): LibraryEntry[] {
  const user = userEntries
    .filter((e) => !e.factory)
    .map((e) => ({ id: e.id, patch: clonePatch(e.patch), factory: false }));
  return [...factoryEntries(), ...user];
}

/** The next free `user-<n>`, smallest n not used by any existing id. */
export function nextUserId(existingIds: Iterable<string>): string {
  const used = new Set(existingIds);
  let n = 1;
  while (used.has(`user-${n}`)) n += 1;
  return `user-${n}`;
}

function allIds(user: readonly LibraryEntry[]): string[] {
  return [...FACTORY_PRESETS.map((f) => f.id), ...user.map((e) => e.id)];
}

function userOnly(entries: readonly LibraryEntry[]): LibraryEntry[] {
  return entries.filter((e) => !e.factory);
}

/**
 * Save a Patch. A name already used by another Patch of the same Engine_Kind is a clash:
 * nothing changes unless `confirm` is true, which replaces that user Patch (R7.3).
 * A Factory_Preset's name can never be replaced.
 */
export function savePatch(
  userEntries: readonly LibraryEntry[],
  patch: Patch,
  confirm = false,
): SaveResult {
  const user = userOnly(userEntries);
  const preset = FACTORY_PRESETS.find((f) => f.patch.engine === patch.engine && f.patch.name === patch.name);
  if (preset !== undefined) return { ok: false, reason: "preset-name", existingId: preset.id };
  const clash = user.find((e) => e.patch.engine === patch.engine && e.patch.name === patch.name);
  if (clash !== undefined) {
    if (!confirm) return { ok: false, reason: "clash", existingId: clash.id };
    const entries = user.map((e) =>
      e.id === clash.id ? { id: e.id, patch: clonePatch(patch), factory: false } : e,
    );
    return { ok: true, entries, id: clash.id };
  }
  const id = nextUserId(allIds(user));
  return { ok: true, entries: [...user, { id, patch: clonePatch(patch), factory: false }], id };
}

/** Copy a Patch as `<name> copy`, cut to 32 characters (R7.4). */
export function duplicatePatch(userEntries: readonly LibraryEntry[], sourceId: string): SaveResult | null {
  const user = userOnly(userEntries);
  const source = [...factoryEntries(), ...user].find((e) => e.id === sourceId);
  if (source === undefined) return null;
  const copy = clonePatch(source.patch);
  copy.name = duplicatePatchName(source.patch.name);
  return savePatch(user, copy);
}

/** Editing a Factory_Preset saves the edit as a new user Patch; the preset is untouched (R7.5). */
export function editFactory(
  userEntries: readonly LibraryEntry[],
  factoryId: string,
  edited: Patch,
): SaveResult | null {
  const preset = FACTORY_PRESETS.find((f) => f.id === factoryId);
  if (preset === undefined) return null;
  const next = clonePatch(edited);
  if (next.engine === preset.patch.engine && next.name === preset.patch.name) {
    next.name = duplicatePatchName(next.name);
  }
  return savePatch(userEntries, next);
}

/** The Scenes whose parts use this Patch id, for the delete warning (R7.4). */
export function usageOf(patchId: string, scenes: ReadonlyArray<UsageScene | null>): SceneUsage[] {
  const out: SceneUsage[] = [];
  scenes.forEach((scene, index) => {
    if (scene !== null && scene.parts.some((p) => p.patchId === patchId)) {
      out.push({ index, name: scene.name });
    }
  });
  return out;
}

/** Delete a user Patch. A Factory_Preset cannot be deleted. */
export function deletePatch(userEntries: readonly LibraryEntry[], id: string): DeleteResult {
  if (FACTORY_PRESETS.some((f) => f.id === id)) return { ok: false, reason: "factory" };
  const user = userOnly(userEntries);
  if (!user.some((e) => e.id === id)) return { ok: false, reason: "not-found" };
  return { ok: true, entries: user.filter((e) => e.id !== id) };
}

export type RenameResult =
  | { ok: true; entries: LibraryEntry[] }
  | { ok: false; reason: "bad-name" | "factory" | "not-found" }
  | { ok: false; reason: "clash"; existingId: string };

/**
 * Rename a user Patch (R20.16). The name is 1 to 32 characters; a name already used by another
 * Patch of the same Engine_Kind (user or Factory_Preset) is a clash. A Factory_Preset is never renamed.
 */
export function renamePatch(userEntries: readonly LibraryEntry[], id: string, name: string): RenameResult {
  if (FACTORY_PRESETS.some((f) => f.id === id)) return { ok: false, reason: "factory" };
  const user = userOnly(userEntries);
  const target = user.find((e) => e.id === id);
  if (target === undefined) return { ok: false, reason: "not-found" };
  const length = Array.from(name).length;
  if (typeof name !== "string" || length < 1 || length > PATCH_NAME_MAX) return { ok: false, reason: "bad-name" };
  const engine = target.patch.engine;
  const preset = FACTORY_PRESETS.find((f) => f.patch.engine === engine && f.patch.name === name);
  if (preset !== undefined) return { ok: false, reason: "clash", existingId: preset.id };
  const other = user.find((e) => e.id !== id && e.patch.engine === engine && e.patch.name === name);
  if (other !== undefined) return { ok: false, reason: "clash", existingId: other.id };
  return {
    ok: true,
    entries: user.map((e) => (e.id === id ? { id: e.id, patch: { ...clonePatch(e.patch), name }, factory: false } : e)),
  };
}

function renamed(base: string, n: number): string {
  const suffix = ` ${n}`;
  return Array.from(base).slice(0, PATCH_NAME_MAX - suffix.length).join("") + suffix;
}

/**
 * Merge imported Patches (R7.9, R12.7). An identical Patch is not added twice; a name clash with
 * different settings is renamed by appending " 2", " 3", and so on. Imported ids are fresh.
 */
export function mergeImported(userEntries: readonly LibraryEntry[], imported: readonly Patch[]): MergeResult {
  let user = userOnly(userEntries);
  let added = 0;
  let skipped = 0;
  let renamedCount = 0;
  for (const incoming of imported) {
    const everything = [...factoryEntries(), ...user];
    if (everything.some((e) => sameSettings(e.patch, incoming))) {
      skipped += 1;
      continue;
    }
    const patch = clonePatch(incoming);
    const taken = (name: string): boolean =>
      everything.some((e) => e.patch.engine === patch.engine && e.patch.name === name);
    if (taken(patch.name)) {
      let n = 2;
      while (taken(renamed(incoming.name, n))) n += 1;
      patch.name = renamed(incoming.name, n);
      renamedCount += 1;
    }
    user = [...user, { id: nextUserId(allIds(user)), patch, factory: false }];
    added += 1;
  }
  return { entries: user, added, skipped, renamed: renamedCount };
}

/** Find a Patch by id in the library, else fall back to the Project's embedded copy (R12.6). */
export function resolvePatch(
  id: string,
  library: readonly LibraryEntry[],
  embedded: Readonly<Record<string, Patch>>,
): Patch | null {
  const found = library.find((e) => e.id === id);
  if (found !== undefined) return found.patch;
  if (Object.prototype.hasOwnProperty.call(embedded, id)) return embedded[id] ?? null;
  return null;
}
