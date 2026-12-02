// Feature: better-songs, Property 133: The Intro gets a quiet-voice passage when one exists
// **Validates: Requirements 2.3**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { assignRoles } from "../../src/app/audio/starterRoles.js";
import { rolesCase, rngOf } from "./roles-gen.js";

describe("P133 The Intro gets a quiet-voice passage when one exists", () => {
  it("gives the Intro a Passage with every voice Bar quiet and band sound, when one exists", () => {
    let exercised = 0;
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
        expect(intro?.everyVoiceBarQuiet).toBe(true);
        expect(intro?.bandMean ?? 0).toBeGreaterThan(0);
      }),
      { numRuns: 200 },
    );
    expect(exercised).toBeGreaterThanOrEqual(100);
  });
});
