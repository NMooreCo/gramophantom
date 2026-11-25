// Property 95: Migration loses nothing. Uses a fake in-memory StorageLike.
// **Validates: Requirements 4.4, 4.5, 4.8, 4.12**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseShelfText } from "../../src/app/audio/shelf";
import { createShelfStore, shelfKey, songKey } from "../../src/app/lib/shelfStore";
import { projectKey } from "../../src/app/lib/store";
import type { StorageLike } from "../../src/app/lib/store";
import { projectFile } from "./generators";
import { serializeProject } from "../../src/app/audio/projectSchema";

class FakeStorage implements StorageLike {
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

describe("P95: migration loses nothing", () => {
  it("moves a stored Project to the first song, equal to the original", () => {
    fc.assert(
      fc.property(projectFile(), (file) => {
        const storage = new FakeStorage();
        storage.data.set(projectKey(file.recordId), serializeProject(file));
        const store = createShelfStore(storage, () => 1000);

        const loaded = store.loadShelf(file.recordId);
        expect(loaded.migrated).toBe(true);
        expect(loaded.notice).toBe("none");
        expect(loaded.shelf.songs.map((r) => r.id)).toEqual(["s1"]);
        expect(loaded.shelf.songs[0]?.name).toBe("Song 1");
        expect(loaded.shelf.active).toBe("s1");

        const song = store.loadSong(file.recordId, "s1");
        expect(song.setAside).toBe(false);
        expect(song.project).toEqual(JSON.parse(JSON.stringify(file)));

        // The old key goes last, and the new layout is what remains (4.5).
        expect(storage.data.has(projectKey(file.recordId))).toBe(false);
        expect(storage.data.has(songKey(file.recordId, "s1"))).toBe(true);
        const index = storage.data.get(shelfKey(file.recordId));
        expect(index !== undefined && parseShelfText(index, file.recordId).ok).toBe(true);
      }),
      { numRuns: 100 },
    );
  }, 60_000);

  it("ignores a lingering old key once a Shelf_Index exists", () => {
    fc.assert(
      fc.property(projectFile(), projectFile(), (a, b) => {
        const storage = new FakeStorage();
        storage.data.set(projectKey(a.recordId), serializeProject(a));
        const store = createShelfStore(storage, () => 1000);
        store.loadShelf(a.recordId);
        // A stale old key reappears; the index stays the only source of the list (4.8).
        storage.data.set(projectKey(a.recordId), serializeProject({ ...b, recordId: a.recordId }));
        const again = store.loadShelf(a.recordId);
        expect(again.migrated).toBe(false);
        expect(again.shelf.songs.map((r) => r.id)).toEqual(["s1"]);
        expect(store.loadSong(a.recordId, "s1").project).toEqual(JSON.parse(JSON.stringify(a)));
      }),
      { numRuns: 25 },
    );
  }, 60_000);
});
