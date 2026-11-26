// Feature: scene-variations, Property 113: For all Source_Scenes and Variation_Inputs, writing a Variation leaves the Source_Scene (and the input) deep-equal to a copy taken before, and the written Scene shares no mutable data with it.
// **Validates: Requirements 3.4**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { writeVariation } from "../../src/app/audio/variation.js";
import { fcVariationInput } from "./variation-generators.js";
import { RUNS } from "./variation-helpers.js";

describe("P113 source untouched", () => {
  it("the Source_Scene is never changed and never shared", () => {
    fc.assert(
      fc.property(fcVariationInput(), ({ source, input }) => {
        const before = structuredClone(source);
        const inputBefore = structuredClone(input);
        const out = writeVariation(source, input);
        expect(source).toEqual(before);
        expect(input).toEqual(inputBefore);
        if (!out.ok) return;
        expect(out.scene).not.toBe(source);
        // Scribble over the result; the source must not notice.
        for (const part of out.scene.parts) {
          for (const n of part.notes as unknown as { pitch: number }[]) n.pitch = -1;
          (part.notes as unknown[]).length = 0;
        }
        for (const row of out.scene.pattern as boolean[][]) row.fill(true);
        (out.scene.padSteps as unknown[]).fill(null);
        for (const k of Object.keys(out.scene.lanes)) delete (out.scene.lanes as Record<string, unknown>)[k];
        expect(source).toEqual(before);
      }),
      { numRuns: RUNS },
    );
  }, 180_000);
});
