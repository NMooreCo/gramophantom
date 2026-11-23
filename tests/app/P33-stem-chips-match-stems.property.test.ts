// P33 - Stem filter chips match exactly the records that have the stem (spec: shop-redesign, task 4.6).
// Validates: Requirements 2.4, 2.5, 2.6, 2.7, 2.8, 2.22
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  allPressed,
  listRecords,
  matchesChips,
  pressChip,
  type ChipPress,
  type ChipState,
  type StemChip,
} from "../../src/app/lib/chips.js";
import { chipRecord, chipRecords, chipState } from "./generators.js";

// Brute-force oracle written from the requirement text, not from chips.ts.
function oracleHas(kinds: readonly string[], chip: StemChip): boolean {
  const voice = kinds.some((k) => k === "voice");
  const band = kinds.some((k) => k === "band");
  const instrument = kinds.some((k) => k.startsWith("instrument-"));
  if (chip === "voice") return voice;
  if (chip === "band") return band;
  return instrument || (band && !voice);
}
function oracle(r: { crate: string; kinds: readonly string[] | undefined }, s: ChipState): boolean {
  if (s.crate !== null && r.crate !== s.crate) return false;
  return s.stems.every((c) => r.kinds !== undefined && oracleHas(r.kinds, c));
}

const press: fc.Arbitrary<ChipPress> = fc.oneof(
  fc.constant({ type: "all" as const }),
  fc.constantFrom("blues", "jazz", "dance", "vocal", "novelty").map((key) => ({ type: "crate" as const, key })),
  fc.constantFrom("voice" as const, "band" as const, "instrumental" as const).map((chip) => ({ type: "stem" as const, chip })),
);

describe("P33 - Stem filter chips match exactly the records that have the stem", () => {
  it("matchesChips agrees with the oracle for any record and any chips", () => {
    fc.assert(
      fc.property(chipRecord, chipState, (r, s) => {
        expect(matchesChips(r, s)).toBe(oracle(r, s));
      }),
      { numRuns: 100 },
    );
  });

  it("listRecords returns exactly the oracle's records, in order", () => {
    fc.assert(
      fc.property(chipRecords, chipState, (rs, s) => {
        expect(listRecords(rs, s)).toEqual(rs.filter((r) => oracle(r, s)));
      }),
      { numRuns: 100 },
    );
  });

  it("any sequence of presses lists what the oracle lists for the resulting state", () => {
    fc.assert(
      fc.property(chipRecords, fc.array(press, { maxLength: 12 }), (rs, presses) => {
        let s: ChipState = { crate: null, stems: [] };
        for (const p of presses) {
          s = pressChip(s, p);
          expect(listRecords(rs, s)).toEqual(rs.filter((r) => oracle(r, s)));
          expect(allPressed(s)).toBe(s.crate === null && s.stems.length === 0);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("pressing a stem chip twice restores the state, and a crate is exclusive", () => {
    fc.assert(
      fc.property(chipState, fc.constantFrom("voice" as const, "band" as const, "instrumental" as const), (s, chip) => {
        const twice = pressChip(pressChip(s, { type: "stem", chip }), { type: "stem", chip });
        expect([...twice.stems].sort()).toEqual([...s.stems].sort());
        const c = pressChip(pressChip(s, { type: "crate", key: "blues" }), { type: "crate", key: "jazz" });
        expect(c.crate).toBe("jazz");
      }),
      { numRuns: 100 },
    );
  });
});
