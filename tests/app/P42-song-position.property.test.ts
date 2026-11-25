// Feature: song-builder, Property 42: Every song position maps to exactly one section
// **Validates: Requirements 10.9**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { moveSection, positionToSection, totalBars } from "../../src/app/audio/songTimeline.js";
import { song } from "./generators.js";

describe("P42 Every song position maps to exactly one section", () => {
  it("each position in [0, total) lands in exactly one section, with the right offset", () => {
    fc.assert(
      fc.property(
        song().filter((s) => s.length > 0),
        fc.double({ min: 0, max: 1, noNaN: true, maxExcluded: true }),
        (s, frac) => {
          const total = totalBars(s);
          const pos = Math.min(frac * total, total - 0.001);
          const hit = positionToSection(s, pos);
          expect(hit).not.toBeNull();
          const { index, offsetBars } = hit!;
          let start = 0;
          const containing: number[] = [];
          s.forEach((sec, i) => {
            if (pos >= start && pos < start + sec.bars) containing.push(i);
            start += sec.bars;
          });
          expect(containing).toEqual([index]);
          const before = s.slice(0, index).reduce((a, b) => a + b.bars, 0);
          expect(offsetBars).toBeCloseTo(pos - before, 9);
          expect(offsetBars).toBeGreaterThanOrEqual(0);
          expect(offsetBars).toBeLessThan(s[index]!.bars);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("every whole-bar position maps to a section", () => {
    fc.assert(
      fc.property(song(), (s) => {
        const total = totalBars(s);
        for (let p = 0; p < total; p++) expect(positionToSection(s, p)).not.toBeNull();
        expect(positionToSection(s, total)).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it("moving a section changes no section's length", () => {
    fc.assert(
      fc.property(song(), fc.nat(70), fc.nat(70), (s, from, to) => {
        const moved = moveSection(s, from, to);
        expect(moved.length).toBe(s.length);
        expect(totalBars(moved)).toBe(totalBars(s));
        const sig = (x: typeof s) => x.map((q) => `${q.sceneIndex}:${q.bars}`).sort();
        expect(sig(moved)).toEqual(sig(s));
        if (from < s.length && to < s.length) expect(moved[to]).toEqual(s[from]);
      }),
      { numRuns: 200 },
    );
  });
});
