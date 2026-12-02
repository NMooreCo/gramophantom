// Property 149: Fallback Passages are whole beats aligned to the record's start.
// **Validates: Requirements 8.4, 8.9**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildStarter } from "../../src/app/audio/starter.js";
import { starterInputNoBeatMapTempo } from "./generators.js";

describe("P149: Fallback Passages are whole beats from the record's start", () => {
  it("each Scene phrase starts and ends on a beat, is 4 to 32 beats long, from time 0", () => {
    fc.assert(
      fc.property(starterInputNoBeatMapTempo(), fc.integer({ min: 1, max: 40 }), (input, take) => {
        const s = buildStarter({ ...input, take });
        expect(s.fallback).toBe(true);
        const beat = 60 / s.tempo;
        for (const sc of s.scenes) {
          if (sc.phrase === null) continue;
          const a = sc.phrase.start / beat;
          const b = sc.phrase.end / beat;
          expect(sc.phrase.start).toBeGreaterThanOrEqual(0);
          expect(Math.abs(a - Math.round(a))).toBeLessThan(1e-6);
          expect(Math.abs(b - Math.round(b))).toBeLessThan(1e-6);
          const len = Math.round(b - a);
          expect(len).toBeGreaterThanOrEqual(4);
          expect(len).toBeLessThanOrEqual(32);
        }
      }),
      { numRuns: 200 },
    );
  });
});
