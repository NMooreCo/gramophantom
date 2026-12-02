// Feature: better-songs, Property 134: The Verse gets the passage holding the first voiced bar
// **Validates: Requirements 2.4**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { assignRoles } from "../../src/app/audio/starterRoles.js";
import { rolesCase, rngOf } from "./roles-gen.js";

describe("P134 The Verse gets the passage holding the first voiced bar", () => {
  it("holds the first Voiced_Bar, in its first Bar whenever such a Passage exists", () => {
    let exercised = 0;
    fc.assert(
      fc.property(rolesCase, ({ candidates, seed }) => {
        const voiced = candidates.map((c) => c.firstVoicedBeat).filter((b): b is number => b !== null);
        fc.pre(voiced.length > 0);
        exercised++;
        const first = Math.min(...voiced);
        const { verse } = assignRoles(candidates, true, rngOf(seed));
        expect(verse.startBeat).toBeLessThanOrEqual(first);
        expect(first + 4).toBeLessThanOrEqual(verse.endBeat);
        if (candidates.some((c) => c.passage.startBeat === first)) expect(verse.startBeat).toBe(first);
      }),
      { numRuns: 200 },
    );
    expect(exercised).toBeGreaterThanOrEqual(100);
  });
});
