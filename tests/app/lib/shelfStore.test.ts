// Shelf store tests (song-shelf task 6.2). Uses a fake in-memory StorageLike.
// Requirements: 4.4, 4.5, 4.6, 4.7, 4.8, 5.1, 5.2, 5.3, 5.4
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { emptyShelf, serializeShelf } from "../../../src/app/audio/shelf";
import type { ShelfIndex } from "../../../src/app/audio/shelf";
import { serializeProject } from "../../../src/app/audio/projectSchema";
import {
  createShelfStore,
  shelfKey,
  shelfSetAsideKey,
  songKey,
  songSetAsideKey,
} from "../../../src/app/lib/shelfStore";
import { projectKey, setAsideKey } from "../../../src/app/lib/store";
import type { StorageLike } from "../../../src/app/lib/store";
import { projectFile } from "../generators";

class FakeStorage implements StorageLike {
  data = new Map<string, string>();
  canList = true;
  /** Keys whose write throws. */
  failKeys = new Set<string>();
  /** Keys whose read-back returns nothing after a write. */
  lostKeys = new Set<string>();
  get length(): number {
    return this.data.size;
  }
  key(i: number): string | null {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(key: string): string | null {
    if (this.lostKeys.has(key)) return null;
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failKeys.has(key)) throw new Error("QuotaExceededError");
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

/** A storage that cannot list keys. */
class NoListStorage implements StorageLike {
  data = new Map<string, string>();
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
const sample = (seed: number) => ({
  ...fc.sample(projectFile(), { numRuns: 1, seed })[0]!,
  recordId: REC,
});
const proj = sample(7);
const proj2 = sample(8);
const NOW = () => 5000;

function shelfOf(ids: string[], active: string | null): ShelfIndex {
  return {
    ...emptyShelf(REC),
    active,
    nextSeq: ids.length + 1,
    songs: ids.map((id, i) => ({ id, name: `Song ${i + 1}`, take: null, form: null, bars: 4, editedAt: 1 })),
  };
}

describe("migration steps", () => {
  it("loads a record with nothing stored as an empty shelf", () => {
    const r = createShelfStore(new FakeStorage(), NOW).loadShelf(REC);
    expect(r).toEqual({ shelf: emptyShelf(REC), notice: "none", migrated: false });
  });

  it("writes the entry and the index, then removes the old key", () => {
    const s = new FakeStorage();
    s.data.set(projectKey(REC), serializeProject(proj));
    const r = createShelfStore(s, NOW).loadShelf(REC);
    expect(r.migrated).toBe(true);
    expect(r.shelf.songs[0]).toMatchObject({ id: "s1", name: "Song 1", take: null, form: null, editedAt: 5000 });
    expect(s.data.has(projectKey(REC))).toBe(false);
  });

  it("keeps the old key when the entry write fails, and migrates again later", () => {
    const s = new FakeStorage();
    s.data.set(projectKey(REC), serializeProject(proj));
    s.failKeys.add(songKey(REC, "s1"));
    const store = createShelfStore(s, NOW);
    const first = store.loadShelf(REC);
    expect(first.migrated).toBe(false);
    expect(s.data.has(projectKey(REC))).toBe(true);
    expect(s.data.has(shelfKey(REC))).toBe(false);
    // The song stays readable under the old key for this visit.
    expect(store.loadSong(REC, "s1").project).toEqual(JSON.parse(JSON.stringify(proj)));
    s.failKeys.clear();
    expect(store.loadShelf(REC).migrated).toBe(true);
    expect(s.data.has(projectKey(REC))).toBe(false);
  });

  it("keeps the old key and leaves no half layout when the index write fails", () => {
    const s = new FakeStorage();
    s.data.set(projectKey(REC), serializeProject(proj));
    s.failKeys.add(shelfKey(REC));
    const r = createShelfStore(s, NOW).loadShelf(REC);
    expect(r.migrated).toBe(false);
    expect(s.data.has(projectKey(REC))).toBe(true);
    expect(s.data.has(songKey(REC, "s1"))).toBe(false);
    expect(s.data.has(shelfKey(REC))).toBe(false);
  });

  it("keeps the old key when the read-back finds nothing", () => {
    const s = new FakeStorage();
    s.data.set(projectKey(REC), serializeProject(proj));
    s.lostKeys.add(shelfKey(REC));
    const r = createShelfStore(s, NOW).loadShelf(REC);
    expect(r.migrated).toBe(false);
    expect(s.data.has(projectKey(REC))).toBe(true);
    expect(s.data.has(shelfKey(REC))).toBe(false);
  });

  it("sets aside an unreadable old value and starts empty", () => {
    const s = new FakeStorage();
    s.data.set(projectKey(REC), "{not json");
    const r = createShelfStore(s, NOW).loadShelf(REC);
    expect(r.notice).toBe("set-aside-song");
    expect(r.shelf.songs).toEqual([]);
    expect(s.data.get(setAsideKey(REC))).toBe("{not json");
    expect(s.data.has(projectKey(REC))).toBe(false);
  });

  it("ignores a lingering old key when an index exists", () => {
    const s = new FakeStorage();
    const store = createShelfStore(s, NOW);
    expect(store.createSong(shelfOf(["s1"], "s1"), "s1", proj)).toBe("ok");
    s.data.set(projectKey(REC), serializeProject(proj2));
    const r = store.loadShelf(REC);
    expect(r.migrated).toBe(false);
    expect(r.shelf.songs.map((x) => x.id)).toEqual(["s1"]);
  });
});

describe("damaged entries", () => {
  it("sets aside an unreadable song entry on load", () => {
    const s = new FakeStorage();
    s.data.set(songKey(REC, "s1"), "garbage");
    const r = createShelfStore(s, NOW).loadSong(REC, "s1");
    expect(r).toEqual({ project: null, setAside: true });
    expect(s.data.get(songSetAsideKey(REC, "s1"))).toBe("garbage");
    expect(s.data.has(songKey(REC, "s1"))).toBe(false);
  });

  it("drops a row with no entry and moves the active song, silently", () => {
    const s = new FakeStorage();
    const store = createShelfStore(s, NOW);
    expect(store.createSong(shelfOf(["s1", "s2"], "s1"), "s2", proj)).toBe("ok");
    const r = store.loadShelf(REC);
    expect(r.notice).toBe("none");
    expect(r.shelf.songs.map((x) => x.id)).toEqual(["s2"]);
    expect(r.shelf.active).toBe("s2");
  });
});

describe("unreadable index", () => {
  function damaged(s: StorageLike): void {
    const store = createShelfStore(s, NOW);
    store.createSong(shelfOf(["s1"], "s1"), "s1", proj);
    store.createSong(shelfOf(["s1", "s2"], "s1"), "s2", proj2);
    s.setItem(shelfKey(REC), "not an index");
  }

  it("rebuilds from the entry keys when the storage can list them", () => {
    const s = new FakeStorage();
    damaged(s);
    const r = createShelfStore(s, NOW).loadShelf(REC);
    expect(r.notice).toBe("recovered");
    expect(r.shelf.songs.map((x) => [x.id, x.name])).toEqual([
      ["s1", "Recovered song 1"],
      ["s2", "Recovered song 2"],
    ]);
    expect(r.shelf.active).toBe("s1");
    expect(r.shelf.nextSeq).toBe(3);
    expect(s.data.get(shelfSetAsideKey(REC))).toBe("not an index");
  });

  it("starts empty with a notice when the storage cannot list keys", () => {
    const s = new NoListStorage();
    damaged(s);
    const r = createShelfStore(s, NOW).loadShelf(REC);
    expect(r.notice).toBe("set-aside-shelf");
    expect(r.shelf.songs).toEqual([]);
    expect(s.data.get(shelfSetAsideKey(REC))).toBe("not an index");
  });
});

describe("writes", () => {
  it("createSong leaves no entry when the index write fails", () => {
    const s = new FakeStorage();
    s.failKeys.add(shelfKey(REC));
    expect(createShelfStore(s, NOW).createSong(shelfOf(["s1"], "s1"), "s1", proj)).toBe("failed");
    expect(s.data.has(songKey(REC, "s1"))).toBe(false);
  });

  it("commitShelf writes the index text", () => {
    const s = new FakeStorage();
    const shelf = shelfOf(["s1"], "s1");
    expect(createShelfStore(s, NOW).commitShelf(shelf)).toBe("ok");
    expect(s.data.get(shelfKey(REC))).toBe(serializeShelf(shelf));
  });

  it("removeSongEntry removes the entry", () => {
    const s = new FakeStorage();
    const store = createShelfStore(s, NOW);
    store.createSong(shelfOf(["s1"], "s1"), "s1", proj);
    store.removeSongEntry(REC, "s1");
    expect(s.data.has(songKey(REC, "s1"))).toBe(false);
  });

  it("returns failed with no storage", () => {
    const store = createShelfStore(null, NOW);
    expect(store.saveSong(REC, "s1", proj)).toBe("failed");
    expect(store.loadShelf(REC).shelf).toEqual(emptyShelf(REC));
  });
});
