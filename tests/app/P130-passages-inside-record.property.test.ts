// Feature: better-songs, Property 130: Passages stay inside the record
// **Validates: Requirements 1.7**
// Tested at the allPassages level (task 3.3). Task 8.2 adds describe blocks through buildStarter.
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { allPassages } from "../../src/app/audio/passages.js";
import type { BeatLane } from "../../src/app/audio/passages.js";
import { beatMap, starterInputUsable } from "./generators.js";
import { buildStarter } from "../../src/app/audio/starter.js";

const RUNS = { numRuns: 100 };

// The decoded duration may fall anywhere from the first beat to well past the last one.
const lane = fc
  .tuple(beatMap({ maxBeats: 400 }), fc.double({ min: 0, max: 1.2, noNaN: true, noDefaultInfinity: true }))
  .map(([beats, frac]): BeatLane => {
    const last = beats[beats.length - 1] as number;
    return { kind: "band", beats, durationSeconds: last * frac };
  });

describe("P130 Passages stay inside the record (allPassages)", () => {
  it("every Passage lies within the Beat_Map bounds and the decoded duration", () => {
    fc.assert(
      fc.property(lane, fc.boolean(), (l, blues) => {
        const first = l.beats[0] as number;
        const last = l.beats[l.beats.length - 1] as number;
        for (const p of allPassages(l, blues)) {
          expect(p.start).toBeGreaterThanOrEqual(first);
          expect(p.start).toBeGreaterThanOrEqual(0);
          expect(p.end).toBeLessThanOrEqual(last);
          expect(p.end).toBeLessThanOrEqual(l.durationSeconds);
          expect(p.end).toBeGreaterThan(p.start);
        }
      }),
      RUNS,
    );
  });
});

// Task 8.2: the same property through buildStarter.
describe("P130 Passages stay inside the record (buildStarter)", () => {
  it("every Scene phrase lies within the Beat_Map bounds and the decoded duration", () => {
    fc.assert(
      fc.property(starterInputUsable(), ({ input, beats, durationSeconds }) => {
        const s = buildStarter(input);
        if (s.fallback) return;
        const first = beats[0] as number;
        const last = beats[beats.length - 1] as number;
        for (const scene of s.scenes) {
          const ph = scene.phrase as { start: number; end: number };
          expect(ph.start).toBeGreaterThanOrEqual(first);
          expect(ph.end).toBeLessThanOrEqual(last);
          expect(ph.end).toBeLessThanOrEqual(durationSeconds);
          expect(ph.end).toBeGreaterThan(ph.start);
        }
      }),
      RUNS,
    );
  });
});
