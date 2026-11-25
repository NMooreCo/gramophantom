// Property P47: Drum fill is 16 known steps and leaves earlier bars alone (spec: song-builder, task 23.5).
// **Validates: Requirements 21.5, 21.6, 21.8, 21.16**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { makeFill } from "../../src/app/audio/drumFill.js";
import { DRUM_VOICES, STEPS } from "../../src/app/audio/grid.js";
import { sectionBarPlan } from "../../src/app/audio/songTimeline.js";
import { scene } from "./generators.js";

const pattern = fc.array(fc.array(fc.boolean(), { minLength: STEPS, maxLength: STEPS }), {
  minLength: DRUM_VOICES.length,
  maxLength: DRUM_VOICES.length,
});
const seed = fc.integer({ min: 0, max: 4294967295 });

describe("P47: drum fill is 16 known steps and leaves earlier bars alone", () => {
  it("makeFill gives 16 steps of the known voices, a hit in steps 12 to 15, and repeats", () => {
    fc.assert(
      fc.property(pattern, seed, (p, s) => {
        const fill = makeFill(p, s);
        expect(fill).toHaveLength(DRUM_VOICES.length);
        for (const row of fill) {
          expect(row).toHaveLength(STEPS);
          for (const cell of row) expect(typeof cell).toBe("boolean");
        }
        let guard = false;
        for (let step = 12; step < STEPS; step++) for (const row of fill) if (row[step]) guard = true;
        expect(guard).toBe(true);
        expect(makeFill(p, s)).toEqual(fill);
      }),
      { numRuns: 100 },
    );
  });

  it("sectionBarPlan plays the Scene's drums before the last Bar and the fill on the last", () => {
    fc.assert(
      fc.property(scene(), fc.integer({ min: 1, max: 64 }), seed, (sc, bars, s) => {
        const section = { sceneIndex: 0, bars, overrides: { fill: s } };
        for (let bar = 0; bar < bars - 1; bar++) {
          expect(sectionBarPlan(section, sc, bar).drums).toBe(sc.pattern);
        }
        expect(sectionBarPlan(section, sc, bars - 1).drums).toEqual(makeFill(sc.pattern, s));
      }),
      { numRuns: 100 },
    );
  });

  // Regression example: a one-bar Section is all fill, an empty pattern still gets a hit.
  it("a one-Bar Section over an empty pattern plays a fill with a late hit", () => {
    const empty = DRUM_VOICES.map(() => Array.from({ length: STEPS }, () => false));
    const fill = makeFill(empty, 0);
    expect(fill.some((row) => row.slice(12).some(Boolean))).toBe(true);
  });
});
