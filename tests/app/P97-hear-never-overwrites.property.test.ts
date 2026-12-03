// Feature: song-shelf, Property 97: "Hear it built" never overwrites.
// **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.7**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { SHELF_CAP, addTake, hearPlan, serializeShelf } from "../../src/app/audio/shelf";
import { shelfIndex } from "./generators";

const RUNS = { numRuns: 200 };

describe("P97: Hear it built never overwrites", () => {
  it("picks the plan from the song count and leaves the shelf untouched", () => {
    fc.assert(
      fc.property(shelfIndex(), (s) => {
        const before = serializeShelf(s);
        const plan = hearPlan(s);
        expect(serializeShelf(s)).toBe(before);
        if (s.songs.length === 0) {
          expect(plan).toEqual({ kind: "write-take-1" });
        } else if (s.songs.length >= SHELF_CAP) {
          expect(plan).toEqual({ kind: "play-active", reason: "shelf-full" });
        } else {
          expect(plan).toEqual({ kind: "add-take", take: s.nextTake });
        }
      }),
      RUNS,
    );
  });

  it("applying an add-take plan keeps every listed song and adds one at the end", () => {
    fc.assert(
      fc.property(
        shelfIndex().filter((s) => s.songs.length > 0 && s.songs.length < SHELF_CAP),
        fc.constantFrom("blues" as const, "aaba" as const, "verse-chorus" as const, "starter" as const, null),
        fc.integer({ min: 0, max: 64 }),
        fc.integer({ min: 0, max: 2_000_000_000 }),
        (s, form, bars, at) => {
          const plan = hearPlan(s);
          expect(plan.kind).toBe("add-take");
          const next = addTake(s, form, bars, at);
          expect(next.ok).toBe(true);
          if (!next.ok) return;
          expect(next.shelf.songs.length).toBe(s.songs.length + 1);
          expect(next.shelf.songs.slice(0, s.songs.length)).toEqual(s.songs);
          expect(s.songs.some((r) => r.id === next.id)).toBe(false);
          expect(next.shelf.active).toBe(next.id);
          if (plan.kind === "add-take") expect(next.take).toBe(plan.take);
        },
      ),
      RUNS,
    );
  });

  it("on a full shelf the plan plays the active song and a take is refused without change", () => {
    fc.assert(
      fc.property(
        shelfIndex().map((start) => {
          let s = start;
          for (let i = 0; s.songs.length < SHELF_CAP && i < SHELF_CAP; i++) {
            const r = addTake(s, "blues", 8, 1);
            if (!r.ok) break;
            s = r.shelf;
          }
          return s;
        }),
        (s) => {
          expect(s.songs.length).toBe(SHELF_CAP);
          expect(hearPlan(s).kind).toBe("play-active");
          const next = addTake(s, "blues", 8, 1);
          expect(next).toEqual({ ok: false, reason: "full" });
        },
      ),
      RUNS,
    );
  });
});
