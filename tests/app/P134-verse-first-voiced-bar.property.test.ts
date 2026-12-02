// Feature: better-songs, Property 134: The Verse gets the passage holding the first voiced bar
// **Validates: Requirements 2.4, 2.10**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { assignRoles, hasRoom } from "../../src/app/audio/starterRoles.js";
import { hasCompletion, pairwiseDisjoint, rolesCase, rngOf } from "./roles-gen.js";

describe("P134 The Verse gets the passage holding the first voiced bar", () => {
  it("holds the first Voiced_Bar, in its first Bar whenever such a Passage exists (subject to the non-overlap rule when there is Room)", () => {
    let exercised = 0;
    let roomCases = 0;
    fc.assert(
      fc.property(rolesCase, ({ candidates, seed }) => {
        const voiced = candidates.map((c) => c.firstVoicedBeat).filter((b): b is number => b !== null);
        fc.pre(voiced.length > 0);
        exercised++;
        const first = Math.min(...voiced);
        const roles = assignRoles(candidates, true, rngOf(seed));
        const { verse } = roles;
        if (!hasRoom(candidates)) {
          expect(verse.startBeat).toBeLessThanOrEqual(first);
          expect(first + 4).toBeLessThanOrEqual(verse.endBeat);
          if (candidates.some((c) => c.passage.startBeat === first)) expect(verse.startBeat).toBe(first);
          return;
        }
        // Part A2 (R2.10): with Room the four Passages never overlap; the Verse holds the first Voiced_Bar
        // whenever such a Passage leaves room for three more, and starts on it when one of those does.
        roomCases++;
        expect(pairwiseDisjoint([roles.intro, verse, roles.chorus, roles.break])).toBe(true);
        const holding = candidates.filter(
          (c) => c.passage.startBeat <= first && first + 4 <= c.passage.endBeat && hasCompletion(candidates, [c.passage], 3),
        );
        if (holding.length > 0) {
          expect(verse.startBeat).toBeLessThanOrEqual(first);
          expect(first + 4).toBeLessThanOrEqual(verse.endBeat);
          if (holding.some((c) => c.passage.startBeat === first)) expect(verse.startBeat).toBe(first);
        }
      }),
      { numRuns: 200 },
    );
    expect(exercised).toBeGreaterThanOrEqual(100);
    expect(roomCases).toBeGreaterThan(0);
  });
});
