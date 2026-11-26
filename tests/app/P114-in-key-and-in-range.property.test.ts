// Feature: scene-variations, Property 114: For all Source_Scenes with a Melody_Part or Bass_Part, Variation_Inputs and Effective_Keys, every note the Variation changed is on the key's scale, inside the pitch limits and the part's range, inside the roll, with a length of at least 1 and a velocity of 1 to 127.
// **Validates: Requirements 3.5, 3.6, 3.7**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { MAX_PITCH, MIN_PITCH, rollSteps } from "../../src/app/audio/rollNotes.js";
import { scaleRows } from "../../src/app/audio/scale.js";
import { BASS_RANGE, MELODY_RANGE } from "../../src/app/audio/starter.js";
import { fcVariationInput } from "./variation-generators.js";
import { bassIndexOf, melodyIndexOf, RUNS, written } from "./variation-helpers.js";

const C_MAJOR = { tonic: 0 as const, mode: "major" as const, cents: 0 };

describe("P114 in key and in range", () => {
  it("changed melody and bass notes stay on the scale and in range", () => {
    let checked = 0;
    fc.assert(
      fc.property(fcVariationInput(), ({ source, input }) => {
        const out = written(source, input);
        if (out === undefined) return;
        const mi = melodyIndexOf(source.parts);
        const bi = bassIndexOf(source.parts, mi);
        const scale = new Set(scaleRows(input.key ?? C_MAJOR));
        for (const [index, range] of [
          [mi, MELODY_RANGE],
          [bi, BASS_RANGE],
        ] as const) {
          if (index < 0) continue;
          const was = source.parts[index]!;
          const now = out.scene.parts[index]!;
          if (JSON.stringify(now.notes) === JSON.stringify(was.notes)) continue;
          checked++;
          expect(now.notes.length).toBe(was.notes.length);
          for (const n of now.notes) {
            expect(scale.has(n.pitch)).toBe(true);
            expect(n.pitch).toBeGreaterThanOrEqual(MIN_PITCH);
            expect(n.pitch).toBeLessThanOrEqual(MAX_PITCH);
            expect(n.pitch).toBeGreaterThanOrEqual(range.min);
            expect(n.pitch).toBeLessThanOrEqual(range.max);
            expect(n.step).toBeGreaterThanOrEqual(0);
            expect(n.length).toBeGreaterThanOrEqual(1);
            expect(n.step + n.length).toBeLessThanOrEqual(rollSteps(now.bars));
            expect(n.velocity).toBeGreaterThanOrEqual(1);
            expect(n.velocity).toBeLessThanOrEqual(127);
          }
        }
      }),
      { numRuns: RUNS },
    );
    expect(checked).toBeGreaterThan(0);
  }, 180_000);
});
