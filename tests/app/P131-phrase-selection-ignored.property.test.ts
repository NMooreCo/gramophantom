// Feature: better-songs, Property 131: The user's phrase selection does not affect Passage choice
// **Validates: Requirements 1.6**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { buildStarter } from "../../src/app/audio/starter.js";
import { starterInputUsable } from "./generators.js";

const RUNS = { numRuns: 100 };

const selection = fc
  .tuple(fc.double({ min: 0, max: 50, noNaN: true, noDefaultInfinity: true }), fc.double({ min: 0.1, max: 20, noNaN: true, noDefaultInfinity: true }))
  .map(([start, len]) => ({ start, end: start + len }));

describe("P131 The user's phrase selection does not affect Passage choice", () => {
  it("two inputs differing only in phrase give the same four phrases", () => {
    fc.assert(
      fc.property(starterInputUsable(), fc.option(selection, { nil: null }), fc.option(selection, { nil: null }), ({ input }, p1, p2) => {
        const a = buildStarter({ ...input, phrase: p1 });
        const b = buildStarter({ ...input, phrase: p2 });
        expect(a.scenes.map((s) => s.phrase)).toEqual(b.scenes.map((s) => s.phrase));
        expect(a.tempo).toBe(b.tempo);
        expect(a.fallback).toBe(b.fallback);
      }),
      RUNS,
    );
  });
});
