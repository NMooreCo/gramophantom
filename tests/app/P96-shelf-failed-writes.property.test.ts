// Property 96: A failed write leaves the last good state. The fake storage throws on the k-th write.
// **Validates: Requirements 4.6, 4.9, 4.10, 5.6, 5.7, 5.11**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { barsOf, emptyShelf } from "../../src/app/audio/shelf";
import type { ShelfIndex } from "../../src/app/audio/shelf";
import type { ProjectFile } from "../../src/app/audio/projectSchema";
import { serializeProject } from "../../src/app/audio/projectSchema";
import { createShelfStore, shelfKey, songKey } from "../../src/app/lib/shelfStore";
import { projectKey } from "../../src/app/lib/store";
import type { StorageLike } from "../../src/app/lib/store";
import { projectFile } from "./generators";

class FailingStorage implements StorageLike {
  data = new Map<string, string>();
  writes = 0;
  failAt = Infinity; // 1-based index of the write that throws
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.writes += 1;
    if (this.writes === this.failAt) throw new Error("QuotaExceededError");
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  snapshot(): [string, string][] {
    return [...this.data.entries()].sort(([a], [b]) => a.localeCompare(b));
  }
  armFromNow(k: number): void {
    this.writes = 0;
    this.failAt = k;
  }
}

function shelfWith(recordId: string, ids: string[], file: ProjectFile): ShelfIndex {
  const songs = ids.map((id, i) => ({
    id,
    name: `Song ${i + 1}`,
    take: null,
    form: null,
    bars: barsOf(file.song),
    editedAt: 1000,
  }));
  return { ...emptyShelf(recordId), active: ids[0] ?? null, nextSeq: ids.length + 1, songs };
}

describe("P96: a failed write leaves the last good state", () => {
  it("saveSong that fails keeps the last saved entry", () => {
    fc.assert(
      fc.property(projectFile(), projectFile(), (a, b) => {
        const s = new FailingStorage();
        const store = createShelfStore(s, () => 1000);
        const next = { ...b, recordId: a.recordId };
        expect(store.saveSong(a.recordId, "s1", a)).toBe("ok");
        const before = s.snapshot();
        s.armFromNow(1);
        expect(store.saveSong(a.recordId, "s1", next)).toBe("failed");
        expect(s.snapshot()).toEqual(before);
        expect(store.loadSong(a.recordId, "s1").project).toEqual(JSON.parse(JSON.stringify(a)));
      }),
      { numRuns: 30 },
    );
  }, 60_000);

  it("commitShelf that fails keeps the last good index", () => {
    fc.assert(
      fc.property(projectFile(), (a) => {
        const s = new FailingStorage();
        const store = createShelfStore(s, () => 1000);
        const good = shelfWith(a.recordId, ["s1"], a);
        store.saveSong(a.recordId, "s1", a);
        expect(store.commitShelf(good)).toBe("ok");
        const before = s.snapshot();
        s.armFromNow(1);
        const renamed: ShelfIndex = { ...good, songs: good.songs.map((r) => ({ ...r, name: "Renamed" })) };
        expect(store.commitShelf(renamed)).toBe("failed");
        expect(s.snapshot()).toEqual(before);
        expect(store.loadShelf(a.recordId).shelf).toEqual(good);
      }),
      { numRuns: 30 },
    );
  }, 60_000);

  it("createSong failing at either write leaves no new entry and the old index", () => {
    fc.assert(
      fc.property(projectFile(), projectFile(), fc.integer({ min: 1, max: 2 }), (a, b, k) => {
        const s = new FailingStorage();
        const store = createShelfStore(s, () => 1000);
        const good = shelfWith(a.recordId, ["s1"], a);
        store.saveSong(a.recordId, "s1", a);
        store.commitShelf(good);
        const before = s.snapshot();
        const grown: ShelfIndex = shelfWith(a.recordId, ["s1", "s2"], a);
        s.armFromNow(k);
        expect(store.createSong(grown, "s2", { ...b, recordId: a.recordId })).toBe("failed");
        expect(s.snapshot()).toEqual(before);
        expect(s.data.has(songKey(a.recordId, "s2"))).toBe(false);
        expect(store.loadShelf(a.recordId).shelf).toEqual(good);
      }),
      { numRuns: 30 },
    );
  }, 60_000);

  it("a migration that fails at either write loses nothing and keeps the old key", () => {
    fc.assert(
      fc.property(projectFile(), fc.integer({ min: 1, max: 2 }), (a, k) => {
        const s = new FailingStorage();
        s.data.set(projectKey(a.recordId), serializeProject(a));
        s.armFromNow(k);
        const store = createShelfStore(s, () => 1000);
        const loaded = store.loadShelf(a.recordId);
        expect(loaded.migrated).toBe(false);
        expect(s.data.has(projectKey(a.recordId))).toBe(true);
        expect(s.data.has(shelfKey(a.recordId))).toBe(false);
        expect(store.loadSong(a.recordId, "s1").project).toEqual(JSON.parse(JSON.stringify(a)));
        // The next visit, with writes working, still migrates it whole.
        s.armFromNow(Infinity);
        const again = createShelfStore(s, () => 1000).loadShelf(a.recordId);
        expect(again.migrated).toBe(true);
        expect(createShelfStore(s, () => 1000).loadSong(a.recordId, "s1").project).toEqual(
          JSON.parse(JSON.stringify(a)),
        );
      }),
      { numRuns: 30 },
    );
  }, 60_000);
});
