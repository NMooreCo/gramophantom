// Property 148: The Fallback tempo follows the stems' tempo, or the input tempo.
// **Validates: Requirements 8.2, 8.3**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildStarter } from "../../src/app/audio/starter.js";
import { starterInputNoBeatMapTempo } from "./generators.js";

const fold = (bpm: number): number => {
  let v = bpm;
  while (v < 60) v *= 2;
  while (v > 180) v /= 2;
  return v;
};

describe("P148: the Fallback tempo", () => {
  it("is the rounded median of the stems' tempoBpm folded into 60..180, else the input tempo", () => {
    fc.assert(
      fc.property(starterInputNoBeatMapTempo(), (input) => {
        const s = buildStarter(input);
        expect(s.fallback).toBe(true);
        const bpms = input.stems
          .map((st) => st.tempoBpm)
          .filter((v): v is number => v !== undefined)
          .sort((a, b) => a - b);
        if (bpms.length === 0) {
          expect(s.tempo).toBe(Math.round(input.tempo));
        } else {
          const mid = bpms.length >> 1;
          const median = bpms.length % 2 === 1 ? (bpms[mid] as number) : ((bpms[mid - 1] as number) + (bpms[mid] as number)) / 2;
          expect(s.tempo).toBe(Math.round(fold(median)));
        }
        expect(s.tempo).toBeGreaterThanOrEqual(60);
        expect(s.tempo).toBeLessThanOrEqual(180);
      }),
      { numRuns: 200 },
    );
  });
});
