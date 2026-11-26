// Feature: scene-variations, Property 115: For all Source_Scenes and Variation_Inputs, the Variation introduces no Lane, Pad_Bank, Pad or Guest_Entry that its inputs do not already hold.
// **Validates: Requirements 3.8**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { resolvePadRef } from "../../src/app/audio/padStepRow.js";
import { fcVariationInput } from "./variation-generators.js";
import { RUNS, written } from "./variation-helpers.js";

describe("P115 only known Lanes, Pad_Banks and Guest_Entries", () => {
  it("adds no unknown id", () => {
    fc.assert(
      fc.property(fcVariationInput(), ({ source, input, guests }) => {
        const out = written(source, input);
        if (out === undefined) return;
        const scene = out.scene;
        const sourceLanes = Object.keys(source.lanes);
        for (const k of Object.keys(scene.lanes)) expect(sourceLanes).toContain(k);
        expect(scene.phrase).toEqual(source.phrase);

        const bankIds = input.banks.map((b) => b.id);
        const guestIds = new Set(guests.map((g) => g.id));
        scene.padSteps.forEach((cell, i) => {
          if (cell === null) {
            expect(source.padSteps[i]).toBeNull();
            return;
          }
          expect(bankIds).toContain(cell.bank);
          const pad = resolvePadRef(input.banks, cell);
          const was = source.padSteps[i];
          const unchanged = was !== null && was !== undefined && was.bank === cell.bank && was.pad === cell.pad;
          // a changed cell must land on a filled Pad; an untouched cell may already point at an empty one
          if (!unchanged) expect(pad).not.toBeNull();
          const record = pad?.slice.record;
          if (record !== undefined) expect(guestIds.has(record)).toBe(true);
        });
      }),
      { numRuns: RUNS },
    );
  }, 180_000);
});
