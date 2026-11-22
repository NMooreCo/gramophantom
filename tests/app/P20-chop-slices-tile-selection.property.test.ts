// Feature: record-shop, Property 3: P20 - The 8 Slices tile the selection, in order, each on its own key (R4.5)
// **Validates: Requirements 6.1, 6.2, 6.5**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { PAD_KEYS, padKeyAction, sliceSelection, validatePhrase } from "../../src/app/audio/chop";
import { phrase } from "./generators";

const EXPECTED_KEYS = ["A", "S", "D", "F", "J", "K", "L", ";"];

describe("P20 chop slices tile the selection", () => {
  it("8 slices tile the selection in order, one key each, and each key maps to its slice", () => {
    fc.assert(
      fc.property(phrase, (sel) => {
        expect(validatePhrase(sel).ok).toBe(true);
        const slices = sliceSelection(sel);
        expect(slices).toHaveLength(8);
        expect(slices[0]!.start).toBe(sel.start);
        expect(slices[7]!.end).toBe(sel.end);
        for (let i = 0; i < 8; i++) {
          const s = slices[i]!;
          expect(s.start).toBeLessThan(s.end);
          expect(s.index).toBe(i);
          expect(s.key).toBe(EXPECTED_KEYS[i]);
          if (i < 7) expect(s.end).toBe(slices[i + 1]!.start);
        }
        expect(new Set(slices.map((s) => s.key)).size).toBe(8);
        expect([...PAD_KEYS]).toEqual(EXPECTED_KEYS);
        for (const s of slices) {
          for (const key of [s.key.toLowerCase(), s.key.toUpperCase()]) {
            expect(padKeyAction({ key, repeat: false, typing: false, ctrl: false, alt: false, meta: false })).toEqual({
              type: "play",
              pad: s.index,
            });
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});
