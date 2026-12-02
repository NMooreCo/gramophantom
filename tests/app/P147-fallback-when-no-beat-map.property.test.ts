// Property 147: No usable Beat_Map anywhere builds a Fallback_Starter.
// **Validates: Requirements 8.1, 8.5, 8.6, 8.7**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildStarter } from "../../src/app/audio/starter.js";
import { DEFAULT_MIX } from "../../src/app/audio/deskModel.js";
import { emptyPattern } from "../../src/app/audio/grid.js";
import { emptyPadStepRow } from "../../src/app/audio/padStepRow.js";
import { starterInputNoBeatMap, starterInputShortBeatMap } from "./generators.js";

const holds = (s: ReturnType<typeof buildStarter>): void => {
  expect(s.fallback).toBe(true);
  expect(s.mix).toEqual(DEFAULT_MIX);
  expect(s.patches).toEqual([]);
  expect(s.scenes).toHaveLength(4);
  for (const sc of s.scenes) {
    expect(sc.pattern).toEqual(emptyPattern());
    expect(sc.padSteps).toEqual(emptyPadStepRow());
    expect(sc.parts).toEqual([]);
  }
  for (const sec of s.song) expect(sec.chords).toBeUndefined();
};

describe("P147: no usable Beat_Map builds a Fallback_Starter", () => {
  it("with no Beat_Map on any Lane", () => {
    fc.assert(
      fc.property(starterInputNoBeatMap(), fc.integer({ min: 1, max: 40 }), (base, take) => {
        holds(buildStarter({ ...base, take }));
      }),
      { numRuns: 100 },
    );
  });

  it("with only Beat_Maps of fewer than 33 beats", () => {
    fc.assert(
      fc.property(starterInputShortBeatMap(), fc.integer({ min: 1, max: 40 }), (base, take) => {
        holds(buildStarter({ ...base, take }));
      }),
      { numRuns: 100 },
    );
  });
});
