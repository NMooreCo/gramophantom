// The shelf hooks and the table's wiring (song-shelf task 8.4): useProject with a songId, useShelf over a
// real Store on fake storage, and "Hear it built" as the table drives it (hearPlan, then writeTake).
// The Table itself needs the audio engine and layout, so its effect is covered through the same calls it
// makes (plan, writeTake, noteTake) plus a source check that each plan branch is wired.
// Requirements: 3.4, 3.13, 9.1, 9.2, 9.4, 9.5, 11.12
import fc from "fast-check";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeProject } from "../../../src/app/audio/projectSchema";
import type { ProjectFile } from "../../../src/app/audio/projectSchema";
import { addSong, emptyShelf, SHELF_CAP } from "../../../src/app/audio/shelf";
import type { ShelfIndex } from "../../../src/app/audio/shelf";
import { restore } from "../../../src/app/lib/projectState";
import { emptyScene } from "../../../src/app/audio/sceneModel";
import type { SceneSlot } from "../../../src/app/audio/sceneModel";
import { shelfKey, songKey } from "../../../src/app/lib/shelfStore";
import { createStore, projectKey } from "../../../src/app/lib/store";
import type { StorageLike, Store } from "../../../src/app/lib/store";
import { MSG_FULL, MSG_NAME_EMPTY, MSG_NAME_LONG, useShelf } from "../../../src/app/screens/SeanceTable/useShelf";
import type { UseShelf } from "../../../src/app/screens/SeanceTable/useShelf";
import { useProject } from "../../../src/app/screens/SeanceTable/useProject";
import type { UseProject, UseProjectOptions } from "../../../src/app/screens/SeanceTable/useProject";
import { projectFile } from "../generators";
import { renderHook } from "../renderHook";

const { say } = vi.hoisted(() => ({ say: vi.fn() }));
vi.mock("../../../src/app/components/Announcer", () => ({ say }));

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  key(i: number): string | null {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const REC = "rec-1";
const sample = (seed: number): ProjectFile => ({ ...fc.sample(projectFile(), { numRuns: 1, seed })[0]!, recordId: REC });
const projA = sample(7);
const projB = sample(8);
const CLOCK = 5000;

/** A store with the given songs already on the shelf; the first is open. */
function seeded(n: number): { storage: MemoryStorage; store: Store; shelf: ShelfIndex } {
  const storage = new MemoryStorage();
  const store = createStore(storage, () => CLOCK);
  let shelf = emptyShelf(REC);
  for (let i = 0; i < n; i++) {
    const added = addSong(shelf, { name: `Song ${i + 1}`, take: null, form: null, bars: 4, editedAt: 1 });
    if (!added.ok) throw new Error("full");
    shelf = added.shelf;
    expect(store.createSong(shelf, added.id, i === 0 ? projA : projB)).toBe("ok");
  }
  // Adding makes the new song active; open the first one, as a reload would find it.
  shelf = { ...shelf, active: "s1" };
  expect(store.commitShelf(shelf)).toBe("ok");
  return { storage, store, shelf };
}

beforeEach(() => {
  say.mockClear();
});

// ---------- useProject with a songId ----------

describe("useProject: songId", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const mountProject = (store: Store, over: Partial<UseProjectOptions> = {}) => {
    const onSaved = vi.fn();
    const onDraftChange = vi.fn();
    const h = renderHook<UseProject>(() =>
      useProject({ recordId: REC, store, now: () => 9999, shelf: { onSaved, onDraftChange }, ...over }),
    );
    return { h, onSaved, onDraftChange };
  };
  const withTempo = (p: ProjectFile, tempo: number): ProjectFile => ({ ...p, tempo });

  it("loads the song it is given", () => {
    const { store } = seeded(2);
    const m = mountProject(store, { songId: "s2" });
    expect(m.h.current.tempo).toBe(projB.tempo);
    expect(m.h.current.scenes[0]?.name).toBe(projB.scenes[0]?.name);
    m.h.unmount();
  });

  it("an edit saves into that song's entry, and reports its bars and the time", () => {
    const { store } = seeded(2);
    const m = mountProject(store, { songId: "s2" });
    m.h.current.setTempo(111);
    vi.advanceTimersByTime(600);
    expect(m.onSaved).toHaveBeenCalledTimes(1);
    expect(m.onSaved.mock.calls[0]![1]).toBe(9999);
    expect(store.loadSong(REC, "s2").project?.tempo).toBe(111);
    expect(store.loadSong(REC, "s1").project?.tempo).toBe(projA.tempo);
    m.h.unmount();
  });

  it("a replacement that is not a change (a switch) saves nothing and leaves the edited time alone", () => {
    const { store, storage } = seeded(2);
    const m = mountProject(store, { songId: "s1" });
    const before = storage.getItem(songKey(REC, "s1"));
    m.h.act(() => m.h.current.replaceProject(restore(withTempo(projB, 133), []), { save: false }));
    expect(m.h.current.tempo).toBe(133);
    vi.advanceTimersByTime(2000);
    expect(m.onSaved).not.toHaveBeenCalled();
    expect(storage.getItem(songKey(REC, "s1"))).toBe(before);
    // The next real edit is saved and does set the time.
    m.h.current.setTempo(90);
    vi.advanceTimersByTime(600);
    expect(m.onSaved).toHaveBeenCalledTimes(1);
    expect(m.onSaved.mock.calls[0]![1]).toBe(9999);
    m.h.unmount();
  });

  it("a replacement that is a change (an import) is saved", () => {
    const { store } = seeded(1);
    const m = mountProject(store, { songId: "s1" });
    m.h.act(() => m.h.current.replaceProject(restore(withTempo(projB, 140), [])));
    vi.advanceTimersByTime(600);
    expect(m.onSaved).toHaveBeenCalledTimes(1);
    expect(store.loadSong(REC, "s1").project?.tempo).toBe(140);
    m.h.unmount();
  });

  it("flush saves a pending edit at once", () => {
    const { store } = seeded(1);
    const m = mountProject(store, { songId: "s1" });
    m.h.current.setTempo(77);
    expect(m.onSaved).not.toHaveBeenCalled();
    m.h.current.flush();
    expect(m.onSaved).toHaveBeenCalledTimes(1);
    expect(store.loadSong(REC, "s1").project?.tempo).toBe(77);
    m.h.unmount();
  });

  it("a Draft (songId null) saves nothing until its first change, then hands the file to the shelf", () => {
    const storage = new MemoryStorage();
    const store = createStore(storage, () => CLOCK);
    const m = mountProject(store, { songId: null });
    vi.advanceTimersByTime(2000);
    expect(m.onDraftChange).not.toHaveBeenCalled();
    expect(storage.data.size).toBe(0);
    m.h.current.setTempo(101);
    vi.advanceTimersByTime(600);
    expect(m.onDraftChange).toHaveBeenCalledTimes(1);
    expect((m.onDraftChange.mock.calls[0]![0] as ProjectFile).tempo).toBe(101);
    expect(m.onSaved).not.toHaveBeenCalled();
    // The hook itself writes no song entry; creating the song is the shelf's job.
    expect([...storage.data.keys()].filter((k) => k.startsWith("gramophantom.song."))).toEqual([]);
    m.h.unmount();
  });

  it("the table's own Scene snapshot (setScenesQuietly) is not a change: a Draft stays unsaved, a song keeps its time", () => {
    // What the table does once its lanes settle: Scene A becomes a snapshot (here, the original lane muted).
    const snap = (scenes: readonly SceneSlot[]): SceneSlot[] =>
      scenes.map((s, i) => (i === 0 ? { ...emptyScene("A"), lanes: { original: { mute: true, solo: false, locked: false } } } : s));
    const storage = new MemoryStorage();
    const store = createStore(storage, () => CLOCK);
    const d = mountProject(store, { songId: null });
    d.h.current.setScenesQuietly!((prev) => snap(prev));
    vi.advanceTimersByTime(2000);
    expect(d.onDraftChange).not.toHaveBeenCalled();
    expect(storage.data.size).toBe(0);
    // A real edit after it still counts, and carries the quiet snapshot with it.
    d.h.current.setTempo(101);
    vi.advanceTimersByTime(600);
    expect(d.onDraftChange).toHaveBeenCalledTimes(1);
    d.h.unmount();

    const { store: seededStore } = seeded(1);
    const s = mountProject(seededStore, { songId: "s1" });
    s.h.current.setScenesQuietly!((prev) => snap(prev));
    vi.advanceTimersByTime(2000);
    expect(s.onSaved).not.toHaveBeenCalled();
    s.h.unmount();
  });

  it("without a songId it keeps the old single-Project save", () => {
    const storage = new MemoryStorage();
    const store = createStore(storage, () => CLOCK);
    const m = mountProject(store);
    m.h.current.setTempo(99);
    vi.advanceTimersByTime(600);
    expect(store.loadProject(REC).project?.tempo).toBe(99);
    expect(m.onSaved).not.toHaveBeenCalled();
    m.h.unmount();
  });
});

// ---------- useShelf ----------

const mountShelf = (store: Store) => renderHook<UseShelf>(() => useShelf({ recordId: REC, store, now: () => CLOCK }));
const takeOf = (file: ProjectFile) => (take: number) => ({ file: { ...file, tempo: 60 + take }, form: "blues" as const });

describe("useShelf: rename, delete and Undo", () => {
  it("refuses an empty or too-long name with its message, and keeps the name", () => {
    const { store } = seeded(1);
    const h = mountShelf(store);
    expect(h.current.rename("   ")).toEqual({ ok: false, reason: MSG_NAME_EMPTY });
    expect(h.current.status).toBe(MSG_NAME_EMPTY);
    expect(h.current.rename("x".repeat(41))).toEqual({ ok: false, reason: MSG_NAME_LONG });
    expect(h.current.rows[0]?.name).toBe("Song 1");
    expect(h.current.rename("  Late blues  ").ok).toBe(true);
    expect(h.current.rows[0]?.name).toBe("Late blues");
    expect(store.loadShelf(REC).shelf.songs[0]?.name).toBe("Late blues");
  });

  it("delete removes the row and the entry, and Undo brings both back in place", () => {
    const { store } = seeded(3);
    const h = mountShelf(store);
    h.current.switchTo("s2");
    const out = h.current.remove();
    expect(out).toEqual({ ok: true, id: "s3" });
    expect(h.current.rows.map((r) => r.id)).toEqual(["s1", "s3"]);
    expect(store.loadSong(REC, "s2").project).toBeNull();
    expect(h.current.canUndo).toBe(true);
    expect(h.current.undoName).toBe("Song 2");

    expect(h.current.undo()).toEqual({ ok: true, id: "s2" });
    expect(h.current.rows.map((r) => r.id)).toEqual(["s1", "s2", "s3"]);
    expect(h.current.activeId).toBe("s2");
    expect(h.current.canUndo).toBe(false);
    expect(store.loadSong(REC, "s2").project?.tempo).toBe(projB.tempo);
  });

  it("a switch writes the Active_Song to the index and says which song is open", () => {
    const { store } = seeded(2);
    const h = mountShelf(store);
    expect(h.current.switchTo("s2")).toEqual({ ok: true, id: "s2" });
    expect(h.current.status).toBe("Song 2 is open");
    expect(store.loadShelf(REC).shelf.active).toBe("s2");
    expect(h.current.switchTo("nope").ok).toBe(false);
  });

  it("noteEdited stores the Bar count and the edited time of the Active_Song only", () => {
    const { store } = seeded(2);
    const h = mountShelf(store);
    h.current.noteEdited(20, 8000);
    expect(h.current.rows[0]).toMatchObject({ bars: 20, editedAt: 8000 });
    expect(h.current.rows[1]).toMatchObject({ bars: 4, editedAt: 1 });
  });
});

describe("Hear it built: what the table does with the shelf", () => {
  it("an empty shelf: the plan is Take 1, and nothing is stored until the first change", () => {
    const storage = new MemoryStorage();
    const h = mountShelf(createStore(storage, () => CLOCK));
    expect(h.current.plan).toEqual({ kind: "write-take-1" });
    expect(h.current.activeId).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it("a shelf with songs: the next Take goes in as a new song, and every existing song is untouched", () => {
    const { store, storage } = seeded(2);
    const h = mountShelf(store);
    h.current.noteTake("verse-chorus"); // song s1 carries Take 1, so the counter is 2
    expect(h.current.plan).toEqual({ kind: "add-take", take: 2 });
    const before = ["s1", "s2"].map((id) => storage.getItem(songKey(REC, id)));

    const built = vi.fn(takeOf(projA));
    const out = h.current.writeTake(built);
    expect(built).toHaveBeenCalledWith(2);
    expect(out).toMatchObject({ ok: true, id: "s3", take: 2 });
    expect(h.current.rows.map((r) => r.name)).toEqual(["Song 1", "Song 2", "Take 2"]);
    expect(h.current.activeId).toBe("s3");
    expect(["s1", "s2"].map((id) => storage.getItem(songKey(REC, id)))).toEqual(before);
    expect(store.loadSong(REC, "s3").project?.tempo).toBe(62);
    expect(h.current.plan).toEqual({ kind: "add-take", take: 3 });
    expect(store.loadShelf(REC).shelf).toEqual(h.current.shelf);
  });

  it("an empty shelf then Take 1 on the Draft's first change, and the next visit adds Take 2", () => {
    const storage = new MemoryStorage();
    const store = createStore(storage, () => CLOCK);
    const h = mountShelf(store);
    // The table's Draft path: Take 1 builds into the Draft, the first autosave creates the song, then noteTake.
    expect(h.current.createFromDraft(projA)).toEqual({ ok: true, id: "s1" });
    h.current.noteTake("blues");
    expect(h.current.rows[0]).toMatchObject({ take: 1, form: "blues" });
    expect(h.current.plan).toEqual({ kind: "add-take", take: 2 });
  });

  it("a full shelf: the plan plays the open song, and writing a Take adds nothing and says the shelf is full", () => {
    const { store, storage } = seeded(SHELF_CAP);
    const h = mountShelf(store);
    expect(h.current.isFull).toBe(true);
    expect(h.current.plan).toEqual({ kind: "play-active", reason: "shelf-full" });
    const before = [...storage.data.entries()];
    const out = h.current.writeTake(takeOf(projA));
    expect(out).toEqual({ ok: false, reason: MSG_FULL });
    expect(h.current.rows).toHaveLength(SHELF_CAP);
    expect(h.current.activeId).toBe("s1");
    expect([...storage.data.entries()]).toEqual(before);
  });

  it("a migrated record: the old Project is song 1, and Hear it built adds Take 1 beside it", () => {
    const storage = new MemoryStorage();
    storage.data.set(projectKey(REC), serializeProject(projA));
    const store = createStore(storage, () => CLOCK);
    const h = mountShelf(store);
    expect(h.current.migrated).toBe(true);
    expect(h.current.rows.map((r) => r.id)).toEqual(["s1"]);
    expect(h.current.plan).toEqual({ kind: "add-take", take: 1 });
    const entry = storage.getItem(songKey(REC, "s1"));
    expect(h.current.writeTake(takeOf(projB))).toMatchObject({ ok: true, id: "s2", take: 1 });
    expect(h.current.rows.map((r) => r.name)).toEqual(["Song 1", "Take 1"]);
    expect(storage.getItem(songKey(REC, "s1"))).toBe(entry);
    expect(storage.getItem(projectKey(REC))).toBeNull();
    expect(storage.getItem(shelfKey(REC))).not.toBeNull();
  });

  it("a Take that cannot be stored leaves the shelf as it was", () => {
    const { store, storage } = seeded(1);
    const h = mountShelf(store);
    const setItem = storage.setItem.bind(storage);
    storage.setItem = (k, v) => {
      if (k.startsWith("gramophantom.song.") || k.startsWith("gramophantom.shelf.")) throw new Error("QuotaExceededError");
      setItem(k, v);
    };
    const before = h.current.rows;
    const out = h.current.writeTake(takeOf(projA));
    expect(out.ok).toBe(false);
    expect(h.current.rows).toBe(before);
    expect(h.current.activeId).toBe("s1");
  });
});

describe("SeanceTable: the Hear it built branches are wired to the plan", () => {
  const src = readFileSync(join(process.cwd(), "src", "app", "screens", "SeanceTable", "SeanceTable.tsx"), "utf8");
  const effect = src.slice(src.indexOf("const plan = shelf.plan;"), src.indexOf("setHearGo(true);"));

  it("write-take-1 summons a starter, add-take writes a new song, and a full shelf only says so", () => {
    expect(effect).toMatch(/plan\.kind === "write-take-1"\)\s*\{\s*onSummonStarter\(\)/);
    expect(effect).toMatch(/plan\.kind === "add-take"\)\s*\{\s*const out = writeTakeNow\(\)/);
    const full = effect.slice(effect.lastIndexOf("} else {"));
    expect(full).toContain("The shelf is full, so your open song plays. Delete a song to hear a new take.");
    expect(full).toContain("say(text)");
    expect(full).not.toMatch(/onSummonStarter|writeTakeNow|applyStarter|replaceProject/);
  });

  it("the Hear it built effect never replaces: no replaceProject or applyStarter outside the three branches", () => {
    expect(effect).not.toMatch(/replaceProject|applyStarter|setScenes|setSong/);
  });
});
