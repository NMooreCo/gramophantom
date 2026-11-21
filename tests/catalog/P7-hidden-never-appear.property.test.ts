// Feature: catalog-api, Property 2: P7 - Hidden, pending and withdrawn records never appear
// Requirement tags: R2.2, R2.6
// Validates: Requirements 4.8, 4.9, 5.2, 5.3, 5.4, 8.3, 8.4, 8.8, 8.10, 8.12
//
// Pure: policy.ts and listing.ts only. The result is compared with the label the Store state
// generator put on each side, never with the Policy's own output.

import * as fc from "fast-check";
import { describe, it, expect } from "vitest";
import { arrivals, assessedSides, crateCounts, crateList, search } from "../../src/catalog/listing.js";
import policy from "../../src/catalog/policy.js";
import { CRATES } from "../../src/catalog/types.js";
import { storeState, usWideDate } from "./generators.js";

describe("P7: hidden, pending and withdrawn records never appear", () => {
  it("lists exactly the sides the generator labelled listable, in every list", () => {
    fc.assert(
      fc.property(storeState, usWideDate, (state, date) => {
        const sides = assessedSides(
          state.discs.map((value) => ({ ok: true as const, value })),
          date,
          policy,
        );
        const everySide = state.discs.flatMap((d) => d.sides);
        expect(sides).toHaveLength(everySide.length);

        const listable = new Set(everySide.filter((s) => state.labels[s.id]!.listable).map((s) => s.id));
        const hidden = everySide.filter((s) => !state.labels[s.id]!.listable);

        // Crate lists and counts.
        const listedInCrates = new Set<string>();
        for (const crate of CRATES) {
          const list = crateList(sides, crate);
          const expected = everySide.filter((s) => s.crate === crate && listable.has(s.id)).map((s) => s.id);
          expect(list.map((i) => i.id).sort()).toEqual(expected.sort());
          for (const item of list) listedInCrates.add(item.id);
        }
        expect([...listedInCrates].sort()).toEqual([...listable].sort());
        const counts = crateCounts(sides);
        expect(counts.map((c) => c.crate)).toEqual([...CRATES]);
        expect(counts.reduce((n, c) => n + c.count, 0)).toBe(listable.size);

        // Search: no query reveals a side that must not appear, and a listed side is found by its title.
        for (const s of hidden) {
          for (const q of [s.title, s.performers, s.personnel[0] ?? ""]) {
            if (q.trim() === "") continue;
            for (const item of search(sides, q)) expect(listable.has(item.id)).toBe(true);
          }
        }
        for (const s of everySide.filter((x) => listable.has(x.id))) {
          if (s.title.trim() === "") continue;
          expect(search(sides, s.title).map((i) => i.id)).toContain(s.id);
        }

        // Arrivals: every listable side arrives in exactly one year, and no hidden side in any.
        const seen = new Map<string, number>();
        for (let year = 1800; year <= 2100; year++) {
          for (const item of arrivals(sides, year)) {
            expect(listable.has(item.id)).toBe(true);
            seen.set(item.id, (seen.get(item.id) ?? 0) + 1);
          }
        }
        for (const id of listable) expect(seen.get(id)).toBe(1);
      }),
      { numRuns: 150 },
    );
  });

  it("never lets a Visible-only label slip through for a hidden category", () => {
    fc.assert(
      fc.property(storeState, usWideDate, (state, date) => {
        const sides = assessedSides(
          state.discs.map((value) => ({ ok: true as const, value })),
          date,
          policy,
        );
        for (const x of sides) {
          const label = state.labels[x.side.id]!;
          expect(x.assessment.visibility.allow).toBe(label.visible);
          if (["serious", "pending", "invalid-rating", "withdrawn"].includes(label.category)) {
            expect(x.assessment.listing.allow).toBe(false);
            expect(policy.decideRecordPage(x.assessment).allow).toBe(false);
            expect(policy.decideProvenance(x.assessment).allow).toBe(false);
          }
        }
      }),
      { numRuns: 150 },
    );
  });
});
