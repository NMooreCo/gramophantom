// Feature: scene-variations, Property 118: For all Source_Scenes and Variation_Inputs with strength "subtle", the Variation keeps the Rhythm: the drum hits, the filled pad-step indices, and each Synth_Part's (step, length) pairs.
// **Validates: Requirements 3.11, 2.14**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { fcVariationInput } from "./variation-generators.js";
import { RUNS, written } from "./variation-helpers.js";

describe("P118 Subtle keeps the Rhythm", () => {
  it("Subtle changes pitches and choices, never the Rhythm", () => {
    let seen = 0;
    fc.assert(
      fc.property(fcVariationInput(), ({ source, input }) => {
        const out = written(source, { ...input, strength: "subtle" });
        if (out === undefined) return;
        seen++;
        const hits = (p: readonly (readonly boolean[])[]): string[] =>
          p.flatMap((row, v) => row.flatMap((on, s) => (on ? [`${v}:${s}`] : [])));
        const filled = (row: readonly unknown[]): number[] => row.flatMap((c, i) => (c === null ? [] : [i]));
        expect(hits(out.scene.pattern)).toEqual(hits(source.pattern));
        expect(filled(out.scene.padSteps)).toEqual(filled(source.padSteps));
        expect(out.scene.parts.length).toBe(source.parts.length);
        out.scene.parts.forEach((p, i) => {
          const was = source.parts[i]!;
          expect(p.notes.map((n) => [n.step, n.length])).toEqual(was.notes.map((n) => [n.step, n.length]));
        });
      }),
      { numRuns: RUNS },
    );
    expect(seen).toBeGreaterThan(0);
  }, 180_000);
});
