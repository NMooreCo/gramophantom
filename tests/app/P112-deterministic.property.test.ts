// Feature: scene-variations, Property 112: For all Source_Scenes and Variation_Inputs, building a Variation twice with equal arguments produces Scenes that serialize to the same text.
// **Validates: Requirements 3.1**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { writeVariation } from "../../src/app/audio/variation.js";
import { fcVariationInput } from "./variation-generators.js";
import { outcomeText, RUNS } from "./variation-helpers.js";

describe("P112 deterministic", () => {
  it("equal arguments give the same Variation text", () => {
    fc.assert(
      fc.property(fcVariationInput(), ({ source, input }) => {
        const a = writeVariation(structuredClone(source), structuredClone(input));
        const b = writeVariation(structuredClone(source), structuredClone(input));
        expect(outcomeText(a)).toBe(outcomeText(b));
        // the same arguments reused (no clone) also agree
        expect(outcomeText(writeVariation(source, input))).toBe(outcomeText(a));
      }),
      { numRuns: RUNS },
    );
  }, 180_000);
});
