// Storage for the Song_Shelf: one Shelf_Index per record and one Song_Entry per song.
// Impure (it touches storage only when called). The Shelf_Index is the commit point:
// a Song_Entry is written before the index that lists it.

import { barsOf, emptyShelf, parseShelfText, serializeShelf, SHELF_CAP } from "../audio/shelf";
import type { ShelfIndex, ShelfRow } from "../audio/shelf";
import { dropDanglingRefs, parseProjectText, serializeProject } from "../audio/projectSchema";
import type { ProjectFile } from "../audio/projectSchema";
import { projectKey, setAsideKey } from "./storageKeys";
import type { StorageLike } from "./storageKeys";

export interface LoadedShelf {
  shelf: ShelfIndex;
  notice: "none" | "set-aside-song" | "set-aside-shelf" | "recovered";
  /** True when the old single-Project key was moved to the new layout during this load. */
  migrated: boolean;
}

export interface LoadedSong {
  project: ProjectFile | null;
  /** True when the entry was unreadable and was copied to its set-aside key. */
  setAside: boolean;
}

export interface ShelfStore {
  loadShelf(recordId: string): LoadedShelf;
  loadSong(recordId: string, songId: string): LoadedSong;
  saveSong(recordId: string, songId: string, file: ProjectFile): "ok" | "failed";
  commitShelf(shelf: ShelfIndex): "ok" | "failed";
  /** Song_Entry first, index second; the entry is removed again if the index write fails. */
  createSong(shelf: ShelfIndex, songId: string, file: ProjectFile): "ok" | "failed";
  /** Best effort, after a delete is committed. */
  removeSongEntry(recordId: string, songId: string): void;
}

export function shelfKey(recordId: string): string {
  return `gramophantom.shelf.${recordId}`;
}
export function songKey(recordId: string, songId: string): string {
  return `gramophantom.song.${recordId}.${songId}`;
}
export function songSetAsideKey(recordId: string, songId: string): string {
  return `gramophantom.setaside.song.${recordId}.${songId}`;
}
export function shelfSetAsideKey(recordId: string): string {
  return `gramophantom.setaside.shelf.${recordId}`;
}

const FIRST_ID = "s1";
const SEQ_ID = /^s(\d+)$/;

function read(storage: StorageLike, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function write(storage: StorageLike, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function remove(storage: StorageLike, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    /* nothing more to do */
  }
}

/** Copy raw text to a set-aside key, then clear the main key. Never throws. */
function setAside(storage: StorageLike, mainKey: string, asideKey: string, raw: string): void {
  write(storage, asideKey, raw);
  remove(storage, mainKey);
}

/** Songs found by scanning keys, in numeric id order. Empty when the storage cannot list keys. */
function scanSongs(storage: StorageLike, recordId: string): { id: string; seq: number; project: ProjectFile }[] {
  const { length } = storage;
  if (typeof length !== "number" || typeof storage.key !== "function") return [];
  const prefix = `gramophantom.song.${recordId}.`;
  const found: { id: string; seq: number; project: ProjectFile }[] = [];
  try {
    for (let i = 0; i < length; i += 1) {
      const key = storage.key(i);
      if (key === null || !key.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      const m = SEQ_ID.exec(id);
      if (!m) continue;
      const raw = read(storage, key);
      if (raw === null) continue;
      const parsed = parseProjectText(raw, recordId);
      if (parsed.ok) found.push({ id, seq: Number(m[1]), project: parsed.project });
    }
  } catch {
    return [];
  }
  return found.sort((a, b) => a.seq - b.seq);
}

export function createShelfStore(storage: StorageLike | null, now: () => number): ShelfStore {
  const entryExists = (recordId: string, id: string): boolean => {
    if (storage === null) return false;
    return read(storage, songKey(recordId, id)) !== null;
  };

  /** Move the old single Project to the new layout. Old key is removed last, after a read-back. */
  function migrate(recordId: string, raw: string): LoadedShelf {
    const empty = emptyShelf(recordId);
    if (storage === null) return { shelf: empty, notice: "none", migrated: false };
    const parsed = parseProjectText(raw, recordId);
    if (!parsed.ok) {
      setAside(storage, projectKey(recordId), setAsideKey(recordId), raw);
      return { shelf: empty, notice: "set-aside-song", migrated: false };
    }
    const project = parsed.project;
    const shelf: ShelfIndex = {
      ...empty,
      active: FIRST_ID,
      nextSeq: 2,
      songs: [{ id: FIRST_ID, name: "Song 1", take: null, form: null, bars: barsOf(project.song), editedAt: now() }],
    };
    const entryKey = songKey(recordId, FIRST_ID);
    const indexKey = shelfKey(recordId);
    const entryText = serializeProject(project);
    const abandon = (): LoadedShelf => {
      remove(storage, indexKey);
      remove(storage, entryKey);
      return { shelf, notice: "none", migrated: false };
    };
    if (!write(storage, entryKey, entryText)) return abandon();
    if (!write(storage, indexKey, serializeShelf(shelf))) return abandon();
    const entryBack = read(storage, entryKey);
    const indexBack = read(storage, indexKey);
    if (entryBack === null || indexBack === null) return abandon();
    const entryParsed = parseProjectText(entryBack, recordId);
    const indexParsed = parseShelfText(indexBack, recordId);
    if (!entryParsed.ok || !indexParsed.ok) return abandon();
    if (serializeProject(entryParsed.project) !== entryText) return abandon();
    if (serializeShelf(indexParsed.shelf) !== serializeShelf(shelf)) return abandon();
    remove(storage, projectKey(recordId));
    return { shelf: indexParsed.shelf, notice: "none", migrated: true };
  }

  function rebuild(recordId: string): LoadedShelf | null {
    if (storage === null) return null;
    const found = scanSongs(storage, recordId).slice(0, SHELF_CAP);
    if (found.length === 0) return null;
    const maxSeq = found.reduce((m, f) => Math.max(m, f.seq), 0);
    const at = now();
    const songs: ShelfRow[] = found.map((f, i) => ({
      id: f.id,
      name: `Recovered song ${i + 1}`,
      take: null,
      form: null,
      bars: barsOf(f.project.song),
      editedAt: at,
    }));
    const first = songs[0];
    const shelf: ShelfIndex = {
      ...emptyShelf(recordId),
      active: first === undefined ? null : first.id,
      nextSeq: maxSeq + 1,
      songs,
    };
    write(storage, shelfKey(recordId), serializeShelf(shelf));
    return { shelf, notice: "recovered", migrated: false };
  }

  return {
    loadShelf(recordId: string): LoadedShelf {
      const empty: LoadedShelf = { shelf: emptyShelf(recordId), notice: "none", migrated: false };
      if (storage === null) return empty;
      const raw = read(storage, shelfKey(recordId));
      if (raw === null) {
        const old = read(storage, projectKey(recordId));
        return old === null ? empty : migrate(recordId, old);
      }
      const parsed = parseShelfText(raw, recordId);
      if (parsed.ok) {
        // A row with no Song_Entry is dropped silently.
        const songs = parsed.shelf.songs.filter((r) => entryExists(recordId, r.id));
        if (songs.length === parsed.shelf.songs.length) {
          return { shelf: parsed.shelf, notice: "none", migrated: false };
        }
        const stillActive = songs.some((r) => r.id === parsed.shelf.active);
        const first = songs[0];
        const active = stillActive ? parsed.shelf.active : first === undefined ? null : first.id;
        return { shelf: { ...parsed.shelf, active, songs }, notice: "none", migrated: false };
      }
      setAside(storage, shelfKey(recordId), shelfSetAsideKey(recordId), raw);
      return rebuild(recordId) ?? { shelf: emptyShelf(recordId), notice: "set-aside-shelf", migrated: false };
    },

    loadSong(recordId: string, songId: string): LoadedSong {
      if (storage === null) return { project: null, setAside: false };
      const key = songKey(recordId, songId);
      let raw = read(storage, key);
      if (raw === null) {
        // A migration that could not finish leaves the song under the old key for this visit.
        if (songId !== FIRST_ID) return { project: null, setAside: false };
        raw = read(storage, projectKey(recordId));
        if (raw === null) return { project: null, setAside: false };
        const old = parseProjectText(raw, recordId);
        return old.ok ? { project: old.project, setAside: false } : { project: null, setAside: false };
      }
      const parsed = parseProjectText(raw, recordId);
      if (parsed.ok) return { project: parsed.project, setAside: false };
      setAside(storage, key, songSetAsideKey(recordId, songId), raw);
      return { project: null, setAside: true };
    },

    saveSong(recordId: string, songId: string, file: ProjectFile): "ok" | "failed" {
      if (storage === null) return "failed";
      try {
        return write(storage, songKey(recordId, songId), serializeProject(dropDanglingRefs(file))) ? "ok" : "failed";
      } catch {
        return "failed";
      }
    },

    commitShelf(shelf: ShelfIndex): "ok" | "failed" {
      if (storage === null) return "failed";
      return write(storage, shelfKey(shelf.recordId), serializeShelf(shelf)) ? "ok" : "failed";
    },

    createSong(shelf: ShelfIndex, songId: string, file: ProjectFile): "ok" | "failed" {
      if (storage === null) return "failed";
      const entryKey = songKey(shelf.recordId, songId);
      let text: string;
      try {
        text = serializeProject(dropDanglingRefs(file));
      } catch {
        return "failed";
      }
      if (!write(storage, entryKey, text)) return "failed";
      if (!write(storage, shelfKey(shelf.recordId), serializeShelf(shelf))) {
        remove(storage, entryKey);
        return "failed";
      }
      return "ok";
    },

    removeSongEntry(recordId: string, songId: string): void {
      if (storage === null) return;
      remove(storage, songKey(recordId, songId));
    },
  };
}
