// P68: Section Bar counts are whole Passages (spec: song-form-polish R1, superseded by better-songs
// Requirement 7; task 11.1). Checks planForm directly, then the Song a built Starter carries.
// **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8**
// **Validates (better-songs): Requirements 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 10.4**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_SECTIONS, MAX_TOTAL_BARS, totalBars } from "../../src/app/audio/songTimeline.js";
import { buildStarter } from "../../src/app/audio/starter.js";
import { planForm } from "../../src/app/audio/starterForm.js";
import type { PassageLength, Role } from "../../src/app/audio/starterForm.js";
import { starterInputWithBeatMap } from "./generators.js";

const length = fc.constantFrom<PassageLength>(4, 8, 12);
const lengths = fc.record({ intro: length, verse: length, chorus: length, break: length });
const ORDER: readonly Role[] = ["intro", "verse", "chorus", "break", "verse", "chorus"];

describe("P68 section Bar counts are whole Passages", () => {
  it("P68: each Section's Bars are a whole multiple (one or two) of its Passage, and the plan stays in the Song's limits", () => {
    fc.assert(
      fc.property(lengths, fc.boolean(), (l, blues) => {
        const { sections } = planForm(l, blues);
        expect(planForm(l, blues)).toEqual({ sections });
        expect(sections.length).toBeLessThanOrEqual(MAX_SECTIONS);
        expect(sections.reduce((n, [, b]) => n + b, 0)).toBeLessThanOrEqual(MAX_TOTAL_BARS);
        sections.forEach(([role, bars], i) => {
          expect(role).toBe(ORDER[i]);
          expect(bars % l[role]).toBe(0);
          expect(bars / l[role]).toBeLessThanOrEqual(2);
          expect(bars).toBeGreaterThan(0);
        });
      }),
      { numRuns: 150 },
    );
  });

  it("P68: literal forms for the default, the 8-Bar Intro and Break, and a blues record", () => {
    const bars = (l: Record<Role, PassageLength>, blues: boolean) => planForm(l, blues).sections.map(([, b]) => b);
    expect(bars({ intro: 4, verse: 8, chorus: 8, break: 4 }, false)).toEqual([4, 8, 8, 4, 8, 8]);
    expect(bars({ intro: 8, verse: 8, chorus: 8, break: 8 }, false)).toEqual([8, 8, 8, 8, 8, 8]);
    expect(bars({ intro: 4, verse: 12, chorus: 12, break: 4 }, true)).toEqual([4, 12, 12, 4, 12, 12]);
    // a blues record whose Passages are not both 12 Bars uses the default form
    expect(bars({ intro: 4, verse: 8, chorus: 12, break: 4 }, true)).toEqual([4, 8, 12, 4, 8, 12]);
  });

  it("P68: a built Starter's Song stays inside the Song's limits and every Section has a positive whole Bar count", () => {
    fc.assert(
      fc.property(starterInputWithBeatMap(), (input) => {
        const a = buildStarter(input);
        expect(a.song.length).toBeLessThanOrEqual(MAX_SECTIONS);
        expect(totalBars(a.song)).toBeLessThanOrEqual(MAX_TOTAL_BARS);
        for (const s of a.song) expect(Number.isInteger(s.bars) && s.bars > 0).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
