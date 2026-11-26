// Feature: scene-variations, Property 117: For all Source_Scenes, Variation_Inputs and Strengths, the number of Aspects whose fields differ in the written Variation is at most ASPECT_BUDGET[strength], and only ticked Aspects differ.
// **Validates: Requirements 3.10, 2.12, 2.13**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { ASPECT_BUDGET } from "../../src/app/audio/variation.js";
import type { Aspect } from "../../src/app/audio/variation.js";
import { fcVariationInput } from "./variation-generators.js";
import { bassIndexOf, melodyIndexOf, RUNS, written } from "./variation-helpers.js";

const text = (v: unknown): string => JSON.stringify(v);

describe("P117 Aspect_Budget", () => {
  it("never changes more Aspects than the Strength allows", () => {
    fc.assert(
      fc.property(fcVariationInput(), ({ source, input }) => {
        const out = written(source, input);
        if (out === undefined) return;
        const mi = melodyIndexOf(source.parts);
        const bi = bassIndexOf(source.parts, mi);
        const differing = new Set<Aspect>();
        out.scene.parts.forEach((p, i) => {
          const was = source.parts[i]!;
          if (text(p.notes) !== text(was.notes)) {
            if (i === mi) differing.add("melody");
            else if (i === bi) differing.add("bass");
            else throw new Error(`part ${i} notes changed but it is neither the melody nor the bass part`);
          }
          if (p.patchId !== was.patchId) differing.add("sound");
        });
        if (text(out.scene.pattern) !== text(source.pattern)) differing.add("drums");
        if (text(out.scene.padSteps) !== text(source.padSteps)) differing.add("pads");

        expect(differing.size).toBeLessThanOrEqual(ASPECT_BUDGET[input.strength]);
        for (const a of differing) expect(input.aspects.has(a)).toBe(true);
        // what the module reports as changed is what really differs
        expect([...out.changed].sort()).toEqual([...differing].sort());
      }),
      { numRuns: RUNS },
    );
  }, 180_000);
});
