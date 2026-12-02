// better-songs task 9.6: a built Starter, unpacked as starterFile does, is a valid Project.
// Validates: Requirements 10.8, 10.9.
import { describe, expect, it } from "vitest";
import { parseProjectText, serializeProject } from "../../../src/app/audio/projectSchema";
import { restore } from "../../../src/app/lib/projectState";
import { createShelfStore } from "../../../src/app/lib/shelfStore";
import { emptyShelf } from "../../../src/app/audio/shelf";
import { RECORDS, build } from "./starterSongs";

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  } as unknown as Storage;
}

describe("a built Starter is a valid Project", () => {
  for (const r of RECORDS) {
    for (const take of [1, 2, 5, 8]) {
      it(`${r.id} take ${take}`, () => {
        const file = build(r.id, r.input, take, { userPatch: false, guest: false });
        const text = serializeProject(file);

        // Passes projectSchema.
        const parsed = parseProjectText(text, r.id);
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;

        // Carries the Starter's own tempo and Mix.
        expect(parsed.project.tempo).toBe(file.tempo);
        expect(parsed.project.mix).toEqual(file.mix);

        // Survives restore unchanged (no patches to embed, no renames).
        const restored = restore(parsed.project, []);
        expect(restored.renamedIds).toEqual({});
        expect(restored.library).toEqual([]);
        expect(serializeProject(restored.project)).toBe(text);

        // Shelf store read-back equals what was written.
        const store = createShelfStore(memoryStorage(), () => 1);
        const shelf = {
          ...emptyShelf(r.id),
          active: "s1",
          nextSeq: 2,
          songs: [{ id: "s1", name: "Song 1", take, form: null, bars: file.song.reduce((n, s) => n + s.bars, 0), editedAt: 1 }],
        };
        expect(store.createSong(shelf, "s1", file)).toBe("ok");
        const back = store.loadSong(r.id, "s1");
        expect(back.setAside).toBe(false);
        expect(back.project).toEqual(parsed.project);
        expect(store.loadShelf(r.id).shelf.songs.map((s) => s.id)).toEqual(["s1"]);
      });
    }
  }
});
