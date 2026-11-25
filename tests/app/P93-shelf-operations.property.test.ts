// Feature: song-shelf, Property 93: Shelf operations keep their invariants
// **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.6, 3.7, 3.8, 3.14, 5.8**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  SHELF_CAP,
  SONG_NAME_MAX,
  addTake,
  deleteSong,
  duplicateSong,
  parseShelfText,
  renameSong,
  restoreSong,
  serializeShelf,
  switchSong,
  touchSong,
} from "../../src/app/audio/shelf";
import type { ShelfIndex } from "../../src/app/audio/shelf";
import { shelfIndex, shelfOps } from "./generators";
import type { ShelfOpSpec } from "./generators";

const RUNS = { numRuns: 200 };

function check(s: ShelfIndex): void {
  expect(s.songs.length).toBeLessThanOrEqual(SHELF_CAP);
  const ids = s.songs.map((r) => r.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const r of s.songs) {
    expect(Number(r.id.slice(1))).toBeLessThan(s.nextSeq);
    expect(r.name).toBe(r.name.trim());
    expect(Array.from(r.name).length).toBeGreaterThanOrEqual(1);
    expect(Array.from(r.name).length).toBeLessThanOrEqual(SONG_NAME_MAX);
  }
  if (s.songs.length === 0) expect(s.active).toBeNull();
  else expect(ids).toContain(s.active);
  expect(s.nextTake).toBeLessThanOrEqual(9999);
  // Every reachable index is one the validator accepts, and the text round-trips.
  const parsed = parseShelfText(serializeShelf(s), s.recordId);
  expect(parsed.ok).toBe(true);
  if (parsed.ok) expect(parsed.shelf).toEqual(s);
}

function apply(s: ShelfIndex, spec: ShelfOpSpec): ShelfIndex {
  const row = s.songs.length === 0 ? undefined : s.songs[("pick" in spec ? spec.pick : 0) % s.songs.length];
  switch (spec.op) {
    case "addTake": {
      const r = addTake(s, spec.form, spec.bars, spec.at);
      if (!r.ok) {
        expect(s.songs.length).toBe(SHELF_CAP);
        return s;
      }
      expect(r.shelf.songs.length).toBe(s.songs.length + 1);
      expect(r.shelf.active).toBe(r.id);
      expect(r.shelf.nextSeq).toBe(s.nextSeq + 1);
      expect(r.shelf.nextTake).toBe(Math.min(9999, s.nextTake + 1));
      expect(r.shelf.songs.at(-1)?.name).toBe(`Take ${s.nextTake}`);
      return r.shelf;
    }
    case "duplicate": {
      const r = duplicateSong(s, row?.id ?? "none", spec.at);
      if (!r.ok) {
        expect(row === undefined || s.songs.length === SHELF_CAP).toBe(true);
        return s;
      }
      const at = s.songs.findIndex((x) => x.id === row?.id);
      expect(r.shelf.songs[at + 1]?.id).toBe(r.id);
      expect(r.shelf.active).toBe(r.id);
      expect(r.shelf.songs.length).toBe(s.songs.length + 1);
      return r.shelf;
    }
    case "rename": {
      const r = renameSong(s, row?.id ?? "none", spec.raw);
      if (!r.ok) {
        if (row !== undefined) expect(["empty", "too-long"]).toContain(r.reason);
        return s;
      }
      expect(r.shelf.songs.find((x) => x.id === row?.id)?.name).toBe(spec.raw.trim());
      expect(r.shelf.songs.length).toBe(s.songs.length);
      expect(r.shelf.active).toBe(s.active);
      return r.shelf;
    }
    case "switch": {
      const next = switchSong(s, row?.id ?? "none");
      expect(next.songs).toEqual(s.songs);
      if (row !== undefined) expect(next.active).toBe(row.id);
      return next;
    }
    case "delete": {
      const r = deleteSong(s, row?.id ?? "none");
      if (r === null) {
        expect(row).toBeUndefined();
        return s;
      }
      expect(r.shelf.songs.length).toBe(s.songs.length - 1);
      expect(r.shelf.songs.some((x) => x.id === row?.id)).toBe(false);
      expect(r.shelf.nextSeq).toBe(s.nextSeq);
      if (s.active !== row?.id) expect(r.shelf.active).toBe(s.active);
      else {
        const want = s.songs[r.index + 1] ?? s.songs[r.index - 1];
        expect(r.shelf.active).toBe(want?.id ?? null);
      }
      return r.shelf;
    }
    case "touch": {
      const next = touchSong(s, row?.id ?? "none", spec.bars, spec.at);
      expect(next.songs.length).toBe(s.songs.length);
      expect(next.active).toBe(s.active);
      return next;
    }
  }
}

describe("P93: shelf operations keep their invariants", () => {
  it("holds after every step of any operation sequence", () => {
    fc.assert(
      fc.property(shelfIndex(), shelfOps(), (start, ops) => {
        let s = start;
        check(s);
        let lastSeq = s.nextSeq;
        let lastTake = s.nextTake;
        for (const spec of ops) {
          s = apply(s, spec);
          check(s);
          expect(s.nextSeq).toBeGreaterThanOrEqual(lastSeq);
          expect(s.nextTake).toBeGreaterThanOrEqual(lastTake);
          lastSeq = s.nextSeq;
          lastTake = s.nextTake;
        }
      }),
      RUNS,
    );
  });

  it("deleting the active song and restoring it gives back the original index", () => {
    fc.assert(
      fc.property(
        shelfIndex().filter((s) => s.songs.length > 0),
        (s) => {
          const id = s.active as string;
          const del = deleteSong(s, id);
          expect(del).not.toBeNull();
          if (del === null) return;
          const back = restoreSong(del.shelf, del.removed, del.index);
          expect(back.ok).toBe(true);
          if (back.ok) expect(back.shelf).toEqual(s);
        },
      ),
      RUNS,
    );
  });

  it("restore refuses a full shelf or a taken id", () => {
    fc.assert(
      fc.property(
        shelfIndex().filter((s) => s.songs.length > 0),
        (s) => {
          const row = s.songs[0];
          if (row === undefined) return;
          const taken = restoreSong(s, row, 0);
          expect(taken.ok).toBe(false);
          const del = deleteSong(s, row.id);
          if (del === null) return;
          const filler = { ...row, id: "s999999" };
          let full = del.shelf;
          while (full.songs.length < SHELF_CAP) {
            full = { ...full, songs: [...full.songs, { ...filler, id: `s${900000 + full.songs.length}` }] };
          }
          const res = restoreSong(full, del.removed, 0);
          expect(res.ok).toBe(false);
        },
      ),
      RUNS,
    );
  });
});
