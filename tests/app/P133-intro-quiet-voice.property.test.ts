// Feature: better-songs, Property 133: The Intro gets a quiet-voice passage when one exists
// **Validates: Requirements 2.3, 2.10**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { assignRoles, hasRoom } from "../../src/app/audio/starterRoles.js";
import { hasCompletion, pairwiseDisjoint, rolesCase, rngOf, spansOverlap } from "./roles-gen.js";

describe("P133 The Intro gets a quiet-voice passage when one exists", () => {
  it("gives the Intro a Passage with every voice Bar quiet and band sound, when one exists (subject to the non-overlap rule when there is Room)", () => {
    let exercised = 0;
    let roomCases = 0;
    fc.assert(
      fc.property(rolesCase, ({ candidates, seed }) => {
        const quiet = candidates.filter((c) => c.everyVoiceBarQuiet && c.bandMean > 0);
        fc.pre(quiet.length > 0);
        exercised++;
        const roles = assignRoles(candidates, true, rngOf(seed));
        const intro = candidates.find(
          (c) => c.passage.startBeat === roles.intro.startBeat && c.passage.endBeat === roles.intro.endBeat,
        );
        expect(intro).toBeDefined();
        if (!hasRoom(candidates)) {
          expect(intro?.everyVoiceBarQuiet).toBe(true);
          expect(intro?.bandMean ?? 0).toBeGreaterThan(0);
          return;
        }
        // Part A2 (R2.10): with Room the four Passages never overlap, and the Intro is quiet whenever a quiet
        // Passage exists that fits beside the Verse (already chosen) and leaves room for the Chorus and Break.
        roomCases++;
        expect(pairwiseDisjoint([roles.intro, roles.verse, roles.chorus, roles.break])).toBe(true);
        const fits = quiet.some(
          (q) => !spansOverlap(q.passage, roles.verse) && hasCompletion(candidates, [roles.verse, q.passage], 2),
        );
        if (fits) {
          expect(intro?.everyVoiceBarQuiet).toBe(true);
          expect(intro?.bandMean ?? 0).toBeGreaterThan(0);
        }
      }),
      { numRuns: 200 },
    );
    expect(exercised).toBeGreaterThanOrEqual(100);
    expect(roomCases).toBeGreaterThan(0);
  });
});
