// Local storage for projects and the patch library (JSON only, no audio).
// The only impure file in the song-builder lib; it touches storage only when called.

import type { LibraryEntry } from "../audio/patchLibrary";
import { validatePatch } from "../audio/patchSchema";
import { dropDanglingRefs, parseProjectText, serializeProject, type ProjectFile } from "../audio/projectSchema";

/** The slice of the Storage interface the store uses, so tests can fake it. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LoadedProject {
  project: ProjectFile | null;
  /** True when a saved project was unreadable and was copied to the set-aside key. */
  setAside: boolean;
}

export interface Store {
  loadProject(recordId: string): LoadedProject;
  saveProject(recordId: string, file: ProjectFile): "ok" | "failed";
  loadPatchLibrary(): LibraryEntry[];
  savePatchLibrary(entries: readonly LibraryEntry[]): "ok" | "failed";
}

export const PATCH_LIBRARY_FORMAT = "gramophantom-patch-library";
export const PATCH_LIBRARY_SCHEMA_VERSION = 1;

export function projectKey(recordId: string): string {
  return `gramophantom.project.${recordId}`;
}
export function setAsideKey(recordId: string): string {
  return `gramophantom.setaside.${recordId}`;
}
export const PATCHES_KEY = "gramophantom.patches";
export const PATCHES_SETASIDE_KEY = "gramophantom.setaside.patches";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Copy raw text to a set-aside key and clear the main key. Never throws. */
function setAsideRaw(storage: StorageLike, mainKey: string, asideKey: string, raw: string): void {
  try {
    storage.setItem(asideKey, raw);
  } catch {
    /* storage full or blocked: still clear the bad value below */
  }
  try {
    storage.removeItem(mainKey);
  } catch {
    /* nothing more to do */
  }
}

/** Parse the library text. Returns null when it is wholly unreadable. */
function parseLibrary(raw: string): LibraryEntry[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed["format"] !== PATCH_LIBRARY_FORMAT) return null;
  if (parsed["schemaVersion"] !== PATCH_LIBRARY_SCHEMA_VERSION) return null;
  const list = parsed["entries"];
  if (!Array.isArray(list)) return null;
  const out: LibraryEntry[] = [];
  const seen = new Set<string>();
  for (const item of list as unknown[]) {
    if (!isRecord(item)) continue;
    const id = item["id"];
    if (typeof id !== "string" || id.length === 0 || seen.has(id)) continue;
    const result = validatePatch(item["patch"]);
    if (!result.ok) continue;
    seen.add(id);
    out.push({ id, patch: result.patch, factory: false });
  }
  return out;
}

export function createStore(storage: StorageLike | null): Store {
  return {
    loadProject(recordId: string): LoadedProject {
      if (storage === null) return { project: null, setAside: false };
      let raw: string | null;
      try {
        raw = storage.getItem(projectKey(recordId));
      } catch {
        return { project: null, setAside: false };
      }
      if (raw === null) return { project: null, setAside: false };
      const result = parseProjectText(raw, recordId);
      if (result.ok) return { project: result.project, setAside: false };
      setAsideRaw(storage, projectKey(recordId), setAsideKey(recordId), raw);
      return { project: null, setAside: true };
    },

    saveProject(recordId: string, file: ProjectFile): "ok" | "failed" {
      if (storage === null) return "failed";
      try {
        // A cell or Track_Mute left pointing at a deleted bank is dropped, so the saved file validates.
        storage.setItem(projectKey(recordId), serializeProject(dropDanglingRefs(file)));
        return "ok";
      } catch {
        return "failed";
      }
    },

    loadPatchLibrary(): LibraryEntry[] {
      if (storage === null) return [];
      let raw: string | null;
      try {
        raw = storage.getItem(PATCHES_KEY);
      } catch {
        return [];
      }
      if (raw === null) return [];
      const entries = parseLibrary(raw);
      if (entries !== null) return entries;
      setAsideRaw(storage, PATCHES_KEY, PATCHES_SETASIDE_KEY, raw);
      return [];
    },

    savePatchLibrary(entries: readonly LibraryEntry[]): "ok" | "failed" {
      if (storage === null) return "failed";
      try {
        const user = entries
          .filter((e) => !e.factory)
          .map((e) => ({ id: e.id, patch: e.patch, factory: false }));
        storage.setItem(
          PATCHES_KEY,
          JSON.stringify({
            format: PATCH_LIBRARY_FORMAT,
            schemaVersion: PATCH_LIBRARY_SCHEMA_VERSION,
            entries: user,
          }),
        );
        return "ok";
      } catch {
        return "failed";
      }
    },
  };
}

/** Resolve the browser's localStorage lazily; absent or throwing (SecurityError) gives null. */
function defaultStorage(): StorageLike | null {
  try {
    const s = (globalThis as { localStorage?: StorageLike }).localStorage;
    return s ?? null;
  } catch {
    return null;
  }
}

export function createLocalStore(storage?: StorageLike | null): Store {
  return createStore(storage === undefined ? defaultStorage() : storage);
}
