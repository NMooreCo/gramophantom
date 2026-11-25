// The Song_Shelf state for one record: the Shelf_Index, the Undo_Stack (page state only) and the
// actions. The Store and the clock are injected so tests can fake them. Give the hook a `key` of the
// record id to switch records.

import { useCallback, useMemo, useRef, useState } from "react";
import {
  addSong,
  addTake,
  barsOf,
  deleteSong,
  duplicateSong,
  hearPlan,
  renameSong,
  restoreSong,
  SHELF_CAP,
  switchSong,
  touchSong,
} from "../../audio/shelf";
import type { HearPlan, ShelfForm, ShelfIndex, ShelfRow } from "../../audio/shelf";
import type { ProjectFile } from "../../audio/projectSchema";
import type { Store } from "../../lib/store";
import { say } from "../../components/Announcer.js";

/** Most deleted songs the Undo_Stack holds. */
export const UNDO_MAX = 12;

export const MSG_NO_ROOM = "There is no room in this browser to keep another song.";
export const MSG_FULL = "The shelf is full. Delete a song to bring this one back.";
export const MSG_NAME_EMPTY = "A song needs a name.";
export const MSG_NAME_LONG = "A song name can be at most 40 characters.";
export const MSG_NOT_SAVED = "That change could not be saved in this browser.";

interface UndoEntry {
  readonly row: ShelfRow;
  readonly index: number;
  readonly project: ProjectFile;
}

export interface UseShelfOptions {
  recordId: string;
  store: Store;
  now?: () => number;
}

/** What an action did. `id` is the Active_Song afterwards (null when the shelf is empty). */
export type ShelfOutcome =
  | { readonly ok: true; readonly id: string | null }
  | { readonly ok: false; readonly reason: string };

export interface TakeBuild {
  readonly file: ProjectFile;
  readonly form: ShelfForm;
}

export interface UseShelf {
  shelf: ShelfIndex;
  rows: readonly ShelfRow[];
  activeId: string | null;
  /** The Shelf_Status text; empty when there is nothing to say. */
  status: string;
  canUndo: boolean;
  /** Name of the song the last Undo would bring back, or null. */
  undoName: string | null;
  isFull: boolean;
  /** What "Hear it built" should do now. */
  plan: HearPlan;
  /** Notice from loading: a song or the index was set aside, or the index was rebuilt. */
  notice: "none" | "set-aside-song" | "set-aside-shelf" | "recovered";
  /** True when loading moved the old single Project to the shelf layout. */
  migrated: boolean;
  /** An empty song: its Project is created by the caller. */
  newSong: (file: ProjectFile) => ShelfOutcome;
  /** A Draft changed for the first time: store it as the first song. */
  createFromDraft: (file: ProjectFile) => ShelfOutcome;
  /** `build` gets the Take_Counter value and returns the Take, or null when it cannot be built. */
  writeTake: (build: (take: number) => TakeBuild | null) => ShelfOutcome & { take?: number };
  duplicate: () => ShelfOutcome;
  rename: (raw: string) => ShelfOutcome;
  remove: () => ShelfOutcome;
  undo: () => ShelfOutcome;
  switchTo: (id: string) => ShelfOutcome;
  /** After an autosave: stores the Bar count and the edited time of the Active_Song. */
  noteEdited: (bars: number, at: number) => void;
  /** Records the take and form the Active_Song now carries ("Summon a starter" on the Active_Song). */
  noteTake: (form: ShelfForm) => void;
  clearStatus: () => void;
}

export function useShelf({ recordId, store, now = Date.now }: UseShelfOptions): UseShelf {
  const [loaded] = useState(() => store.loadShelf(recordId));
  const [shelf, setShelfState] = useState<ShelfIndex>(loaded.shelf);
  const shelfRef = useRef<ShelfIndex>(loaded.shelf);
  const [undo, setUndo] = useState<readonly UndoEntry[]>([]);
  const undoRef = useRef<readonly UndoEntry[]>([]);
  const [status, setStatus] = useState("");
  const storeRef = useRef(store);
  storeRef.current = store;
  const nowRef = useRef(now);
  nowRef.current = now;

  const setShelf = useCallback((next: ShelfIndex): void => {
    shelfRef.current = next;
    setShelfState(next);
  }, []);

  const setUndoStack = useCallback((next: readonly UndoEntry[]): void => {
    undoRef.current = next;
    setUndo(next);
  }, []);

  const tell = useCallback((text: string): void => {
    setStatus(text);
    if (text !== "") say(text);
  }, []);

  const fail = useCallback(
    (reason: string): ShelfOutcome => {
      tell(reason);
      return { ok: false, reason };
    },
    [tell],
  );

  const newSong = useCallback(
    (file: ProjectFile): ShelfOutcome => {
      const cur = shelfRef.current;
      const added = addSong(cur, { name: `Song ${cur.nextSeq}`, take: null, form: null, bars: 0, editedAt: nowRef.current() });
      if (!added.ok) return fail(MSG_FULL);
      const stored = { ...added.shelf, songs: added.shelf.songs.map((r) => (r.id === added.id ? { ...r, bars: barsFrom(file) } : r)) };
      if (storeRef.current.createSong(stored, added.id, file) === "failed") return fail(MSG_NO_ROOM);
      setShelf(stored);
      tell(`${nameOf(stored, added.id)} is open`);
      return { ok: true, id: added.id };
    },
    [fail, setShelf, tell],
  );

  const createFromDraft = useCallback(
    (file: ProjectFile): ShelfOutcome => {
      if (shelfRef.current.songs.length > 0) return { ok: true, id: shelfRef.current.active };
      const cur = shelfRef.current;
      const added = addSong(cur, { name: `Song ${cur.nextSeq}`, take: null, form: null, bars: barsFrom(file), editedAt: nowRef.current() });
      if (!added.ok) return fail(MSG_FULL);
      if (storeRef.current.createSong(added.shelf, added.id, file) === "failed") return fail(MSG_NO_ROOM);
      setShelf(added.shelf);
      return { ok: true, id: added.id };
    },
    [fail, setShelf],
  );

  const writeTake = useCallback(
    (build: (take: number) => TakeBuild | null): ShelfOutcome & { take?: number } => {
      const cur = shelfRef.current;
      const built = build(cur.nextTake);
      if (built === null) return fail(MSG_NOT_SAVED);
      const added = addTake(cur, built.form, barsFrom(built.file), nowRef.current());
      if (!added.ok) return fail(MSG_FULL);
      if (storeRef.current.createSong(added.shelf, added.id, built.file) === "failed") return fail(MSG_NO_ROOM);
      setShelf(added.shelf);
      tell(`Take ${added.take} written`);
      return { ok: true, id: added.id, take: added.take };
    },
    [fail, setShelf, tell],
  );

  const duplicate = useCallback((): ShelfOutcome => {
    const cur = shelfRef.current;
    if (cur.active === null) return fail(MSG_NOT_SAVED);
    const source = storeRef.current.loadSong(recordId, cur.active).project;
    if (source === null) return fail(MSG_NOT_SAVED);
    const added = duplicateSong(cur, cur.active, nowRef.current());
    if (!added.ok) return fail(added.reason === "full" ? MSG_FULL : MSG_NOT_SAVED);
    if (storeRef.current.createSong(added.shelf, added.id, source) === "failed") return fail(MSG_NO_ROOM);
    setShelf(added.shelf);
    tell(`${nameOf(added.shelf, added.id)} added`);
    return { ok: true, id: added.id };
  }, [fail, recordId, setShelf, tell]);

  const rename = useCallback(
    (raw: string): ShelfOutcome => {
      const cur = shelfRef.current;
      if (cur.active === null) return fail(MSG_NOT_SAVED);
      const done = renameSong(cur, cur.active, raw);
      if (!done.ok) return fail(done.reason === "empty" ? MSG_NAME_EMPTY : done.reason === "too-long" ? MSG_NAME_LONG : MSG_NOT_SAVED);
      if (storeRef.current.commitShelf(done.shelf) === "failed") return fail(MSG_NOT_SAVED);
      setShelf(done.shelf);
      tell("");
      return { ok: true, id: done.shelf.active };
    },
    [fail, setShelf, tell],
  );

  const remove = useCallback((): ShelfOutcome => {
    const cur = shelfRef.current;
    if (cur.active === null) return fail(MSG_NOT_SAVED);
    const project = storeRef.current.loadSong(recordId, cur.active).project;
    const gone = deleteSong(cur, cur.active);
    if (gone === null) return fail(MSG_NOT_SAVED);
    // The index without the song is the commit point; the entry goes only after it.
    if (storeRef.current.commitShelf(gone.shelf) === "failed") return fail(MSG_NOT_SAVED);
    storeRef.current.removeSongEntry(recordId, gone.removed.id);
    setShelf(gone.shelf);
    if (project !== null) {
      const next = [...undoRef.current, { row: gone.removed, index: gone.index, project }];
      setUndoStack(next.length > UNDO_MAX ? next.slice(next.length - UNDO_MAX) : next);
    }
    tell(`${gone.removed.name} removed`);
    return { ok: true, id: gone.shelf.active };
  }, [fail, recordId, setShelf, setUndoStack, tell]);

  const undoDelete = useCallback((): ShelfOutcome => {
    const stack = undoRef.current;
    const top = stack[stack.length - 1];
    if (top === undefined) return fail(MSG_NOT_SAVED);
    const back = restoreSong(shelfRef.current, top.row, top.index);
    if (!back.ok) return fail(back.reason === "full" ? MSG_FULL : MSG_NOT_SAVED);
    if (storeRef.current.createSong(back.shelf, top.row.id, top.project) === "failed") return fail(MSG_NO_ROOM);
    setShelf(back.shelf);
    setUndoStack(stack.slice(0, -1));
    tell(`${top.row.name} is back`);
    return { ok: true, id: top.row.id };
  }, [fail, setShelf, setUndoStack, tell]);

  const switchTo = useCallback(
    (id: string): ShelfOutcome => {
      const cur = shelfRef.current;
      if (!cur.songs.some((r) => r.id === id)) return fail(MSG_NOT_SAVED);
      const next = switchSong(cur, id);
      // A failed write only loses which song was open last; the switch itself still happens.
      if (next !== cur) storeRef.current.commitShelf(next);
      setShelf(next);
      tell(`${nameOf(next, id)} is open`);
      return { ok: true, id };
    },
    [fail, setShelf, tell],
  );

  const noteEdited = useCallback(
    (bars: number, at: number): void => {
      const cur = shelfRef.current;
      if (cur.active === null) return;
      const next = touchSong(cur, cur.active, bars, at);
      if (next === cur) return;
      storeRef.current.commitShelf(next);
      setShelf(next);
    },
    [setShelf],
  );

  const noteTake = useCallback(
    (form: ShelfForm): void => {
      const cur = shelfRef.current;
      const id = cur.active;
      if (id === null) return;
      const take = cur.nextTake;
      const next: ShelfIndex = {
        ...cur,
        nextTake: Math.min(9999, take + 1),
        songs: cur.songs.map((r) => (r.id === id ? { ...r, take, form } : r)),
      };
      storeRef.current.commitShelf(next);
      setShelf(next);
    },
    [setShelf],
  );

  const clearStatus = useCallback((): void => setStatus(""), []);

  const plan = useMemo(() => hearPlan(shelf), [shelf]);
  const top = undo[undo.length - 1];

  return {
    shelf,
    rows: shelf.songs,
    activeId: shelf.active,
    status,
    canUndo: top !== undefined,
    undoName: top === undefined ? null : top.row.name,
    isFull: shelf.songs.length >= SHELF_CAP,
    plan,
    notice: loaded.notice,
    migrated: loaded.migrated,
    newSong,
    createFromDraft,
    writeTake,
    duplicate,
    rename,
    remove,
    undo: undoDelete,
    switchTo,
    noteEdited,
    noteTake,
    clearStatus,
  };
}

function barsFrom(file: ProjectFile): number {
  return barsOf(file.song);
}

function nameOf(s: ShelfIndex, id: string): string {
  return s.songs.find((r) => r.id === id)?.name ?? "Song";
}
