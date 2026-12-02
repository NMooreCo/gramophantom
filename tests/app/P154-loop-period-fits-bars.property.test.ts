// Feature: better-songs, Property 154: A loop's period fits its Bars at the Session_Tempo
// **Validates: Requirements 3.4, 3.9**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { buildStarter } from "../../src/app/audio/starter.js";
import type { StarterInput } from "../../src/app/audio/starter.js";
import {
  starterInputDrifting,
  starterInputLongRecord,
  starterInputUsable,
  starterInputWithBeatMap,
} from "./generators.js";

const RUNS = { numRuns: 150 };

const withTake = (input: StarterInput, take: number): StarterInput => ({ ...input, take });
const takes = fc.integer({ min: 1, max: 8 });

const anyUsable: fc.Arbitrary<StarterInput> = fc.oneof(
  fc.tuple(starterInputUsable(), takes).map(([c, t]) => withTake(c.input, t)),
  fc.tuple(starterInputWithBeatMap(), takes).map(([i, t]) => withTake(i, t)),
  fc.tuple(starterInputLongRecord(), takes).map(([i, t]) => withTake(i, t)),
  starterInputDrifting(),
);

/** Beat intervals between two times on the Beat_Lane, counted from the lane's own markers. */
function beatIntervals(beats: readonly number[], start: number, end: number): number {
  const at = (t: number) => beats.findIndex((b) => Math.abs(b - t) < 1e-6);
  const a = at(start);
  const b = at(end);
  if (a < 0 || b < 0) throw new Error(`Passage edge ${start}..${end} is not on a beat marker`);
  return b - a;
}

let checked = 0;
let nonFallback = 0;
let unlockedRoles = 0;

describe("P154 loop period fits its Bars at the Session_Tempo", () => {
  it("every Role that is not stretched loops within 1% of Bars x 240 / Session_Tempo", () => {
    const property = fc.property(anyUsable, (input) => {
        checked += 1;
        const starter = buildStarter(input);
        if (starter.fallback) return;
        nonFallback += 1;
        const band = (input.lanes ?? []).find((l) => l.kind === "band");
        const beats = (band?.beats ?? []) as readonly number[];
        for (let i = 0; i < 4; i++) {
          const scene = starter.scenes[i];
          const phrase = scene?.phrase;
          if (!scene || !phrase) throw new Error(`Scene ${i} has no phrase`);
          const lanes = Object.values(scene.lanes);
          if (lanes.some((l) => l.locked)) continue; // mustStretch Role
          unlockedRoles += 1;
          const bars = beatIntervals(beats, phrase.start, phrase.end) / 4;
          const expected = (bars * 240) / starter.tempo;
          const period = phrase.end - phrase.start;
          expect(Math.abs(period - expected)).toBeLessThanOrEqual(expected * 0.01 + 1e-9);
        }
      });
    fc.assert(property, RUNS);
    // Regression: seed -184562940 once found a Take 1 drifting record at 1.0092% period error (R3.4 lower bound was 0.99).
    fc.assert(property, { ...RUNS, seed: -184562940 });
    // Not vacuous: non-fallback starters with unlocked Roles were checked.
    expect(nonFallback).toBeGreaterThan(0);
    expect(unlockedRoles).toBeGreaterThan(0);
    expect(checked).toBeGreaterThanOrEqual(100);
  });
});
