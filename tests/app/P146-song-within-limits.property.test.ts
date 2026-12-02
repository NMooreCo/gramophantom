/**
 * Feature: better-songs, Property 146: A Starter never exceeds the Song's own limits.
 *
 * **Validates: Requirements 7.7**
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { planForm, type PassageLength, type Role } from "../../src/app/audio/starterForm";
import { MAX_SECTIONS, MAX_TOTAL_BARS } from "../../src/app/audio/songTimeline";

const lengthArb = fc.constantFrom<PassageLength>(4, 8, 12);
const passageLengthsArb = fc.record({
  intro: lengthArb,
  verse: lengthArb,
  chorus: lengthArb,
  break: lengthArb,
}) as fc.Arbitrary<Record<Role, PassageLength>>;

describe("P146 planForm: within the Song's limits", () => {
  it("has at most MAX_SECTIONS Sections and MAX_TOTAL_BARS Bars", () => {
    fc.assert(
      fc.property(passageLengthsArb, fc.boolean(), (lengths, blues) => {
        const { sections } = planForm(lengths, blues);
        const total = sections.reduce((sum, [, bars]) => sum + bars, 0);
        expect(sections.length).toBeLessThanOrEqual(MAX_SECTIONS);
        expect(total).toBeLessThanOrEqual(MAX_TOTAL_BARS);
      }),
      { numRuns: 200 },
    );
  });
});

// ---------------------------------------------------------------------------
// Task 8.4: the same limits through buildStarter (Beat_Map path and Fallback path).
// ---------------------------------------------------------------------------
import { buildStarter } from "../../src/app/audio/starter.js";
import { starterInputNoBeatMap, starterInputUsable, starterInputWithBeatMap } from "./generators.js";

describe("P146 buildStarter: within the Song's limits", () => {
  const within = (s: ReturnType<typeof buildStarter>): void => {
    expect(s.song.length).toBeGreaterThan(0);
    expect(s.song.length).toBeLessThanOrEqual(MAX_SECTIONS);
    expect(s.song.reduce((sum, x) => sum + x.bars, 0)).toBeLessThanOrEqual(MAX_TOTAL_BARS);
  };

  it("holds on a usable Beat_Map Starter", () => {
    fc.assert(
      fc.property(starterInputUsable(), fc.integer({ min: 1, max: 40 }), ({ input }, take) => {
        within(buildStarter({ ...input, take }));
      }),
      { numRuns: 100 },
    );
  });

  it("holds on a Starter with voice and band Beat_Maps", () => {
    fc.assert(
      fc.property(starterInputWithBeatMap(), fc.integer({ min: 1, max: 40 }), (input, take) => {
        within(buildStarter({ ...input, take }));
      }),
      { numRuns: 100 },
    );
  });

  it("holds on a Fallback_Starter", () => {
    fc.assert(
      fc.property(starterInputNoBeatMap(), fc.integer({ min: 1, max: 40 }), (input, take) => {
        const s = buildStarter({ ...input, take });
        expect(s.fallback).toBe(true);
        within(s);
      }),
      { numRuns: 100 },
    );
  });
});
