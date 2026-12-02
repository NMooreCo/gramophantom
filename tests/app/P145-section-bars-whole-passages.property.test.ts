/**
 * Feature: better-songs, Property 145: Section Bar counts are whole multiples of their Passage,
 * repeated at most twice.
 *
 * **Validates: Requirements 7.1, 7.2, 7.8**
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { planForm, type PassageLength, type Role } from "../../src/app/audio/starterForm";

const lengthArb = fc.constantFrom<PassageLength>(4, 8, 12);
export const passageLengthsArb = fc.record({
  intro: lengthArb,
  verse: lengthArb,
  chorus: lengthArb,
  break: lengthArb,
}) as fc.Arbitrary<Record<Role, PassageLength>>;

describe("P145 planForm: Sections are whole Passages", () => {
  it("every Section's Bars is a positive whole multiple of its Passage_Length, at most twice", () => {
    fc.assert(
      fc.property(passageLengthsArb, fc.boolean(), (lengths, blues) => {
        const { sections } = planForm(lengths, blues);
        expect(sections.length).toBeGreaterThan(0);
        for (const [role, bars] of sections) {
          const length = lengths[role];
          expect(Number.isInteger(bars)).toBe(true);
          expect(bars).toBeGreaterThan(0);
          expect(bars % length).toBe(0);
          expect(bars).toBeLessThanOrEqual(length * 2);
        }
      }),
      { numRuns: 200 },
    );
  });
});

// ---------------------------------------------------------------------------
// Task 8.4: the same property through buildStarter (Beat_Map path and Fallback path).
// A Scene's own length in bars is its phrase (end - start) at the Starter's tempo, 4 beats a bar.
// ---------------------------------------------------------------------------
import { buildStarter, type Starter, type StarterInput } from "../../src/app/audio/starter.js";
import { starterInputNoBeatMap, starterInputUsable, starterInputWithBeatMap } from "./generators.js";

// A Scene's own length in bars. On the Beat_Map path a Passage may be stretched to the Session_Tempo, so
// count the beat-lane intervals inside the phrase; on the Fallback path the phrase is whole beats at the tempo.
function sceneBarsOf(s: Starter, input: StarterInput, phrase: { kind: string; start: number; end: number }): number {
  if (s.fallback) return ((phrase.end - phrase.start) * s.tempo) / 60 / 4;
  const beats = input.lanes?.find((l) => l.kind === phrase.kind)?.beats ?? [];
  const eps = 1e-6;
  const inside = beats.filter((b) => b >= phrase.start - eps && b <= phrase.end + eps).length;
  return (inside - 1) / 4;
}

function checkSections(s: Starter, input: StarterInput): void {
  expect(s.song.length).toBeGreaterThan(0);
  for (const section of s.song) {
    const scene = s.scenes[section.sceneIndex];
    expect(scene).toBeDefined();
    expect(Number.isInteger(section.bars)).toBe(true);
    const phrase = scene?.phrase;
    if (phrase === null || phrase === undefined) continue;
    const sceneBars = sceneBarsOf(s, input, phrase);
    const whole = Math.round(sceneBars);
    // The phrase is a whole number of bars (to rounding error), and the Section is 1 or 2 of them.
    expect(Math.abs(sceneBars - whole)).toBeLessThan(0.02 * Math.max(1, whole));
    expect(whole).toBeGreaterThan(0);
    expect(section.bars % whole).toBe(0);
    expect(section.bars).toBeLessThanOrEqual(whole * 2);
  }
}
describe("P145 buildStarter: Sections are whole Passages", () => {
  it("holds on a usable Beat_Map Starter", () => {
    fc.assert(
      fc.property(starterInputUsable(), fc.integer({ min: 1, max: 40 }), ({ input }, take) => {
        { const inp = { ...input, take }; checkSections(buildStarter(inp), inp); }
      }),
      { numRuns: 100 },
    );
  });

  it("holds on a Starter with voice and band Beat_Maps", () => {
    fc.assert(
      fc.property(starterInputWithBeatMap(), fc.integer({ min: 1, max: 40 }), (input, take) => {
        { const inp = { ...input, take }; checkSections(buildStarter(inp), inp); }
      }),
      { numRuns: 100 },
    );
  });

  it("holds on a Fallback_Starter", () => {
    fc.assert(
      fc.property(starterInputNoBeatMap(), fc.integer({ min: 1, max: 40 }), (input, take) => {
        const s = buildStarter({ ...input, take });
        expect(s.fallback).toBe(true);
        checkSections(s, { ...input, take });
      }),
      { numRuns: 100 },
    );
  });
});
