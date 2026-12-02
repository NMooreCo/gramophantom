// Feature: better-songs, Property 135: The Chorus prefers the loudest voiced passage after the verse
// **Validates: Requirements 2.5, 2.6**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { assignRoles } from "../../src/app/audio/starterRoles.js";
import { rolesCase, rngOf } from "./roles-gen.js";

const mean = (c: { voiceMean: number; bandMean: number }): number => (c.voiceMean + c.bandMean) / 2;

describe("P135 The Chorus prefers the loudest voiced passage after the verse", () => {
  it("takes the loudest voiced Passage that starts after the Verse ends, else the next Passage after it", () => {
    let voicedCases = 0;
    let fallbackCases = 0;
    fc.assert(
      fc.property(rolesCase, ({ candidates, seed }) => {
        const roles = assignRoles(candidates, true, rngOf(seed));
        const same = (a: { startBeat: number; endBeat: number }, b: { startBeat: number; endBeat: number }): boolean =>
          a.startBeat === b.startBeat && a.endBeat === b.endBeat;
        const after = candidates.filter((c) => c.passage.startBeat >= roles.verse.endBeat);
        const voiced = after.filter((c) => !c.everyVoiceBarQuiet);
        // The Intro is placed before the Chorus and keeps its Passage.
        const open = (list: typeof after) => list.filter((c) => !same(c.passage, roles.intro));
        const chosen = candidates.find((c) => same(c.passage, roles.chorus));
        expect(chosen).toBeDefined();
        if (open(voiced).length > 0) {
          voicedCases++;
          expect(chosen?.everyVoiceBarQuiet).toBe(false);
          expect(chosen?.passage.startBeat).toBeGreaterThanOrEqual(roles.verse.endBeat);
          expect(mean(chosen as never)).toBe(Math.max(...open(voiced).map(mean)));
        } else if (voiced.length === 0 && open(after).length > 0) {
          fallbackCases++;
          expect(roles.chorus.startBeat).toBe(Math.min(...open(after).map((c) => c.passage.startBeat)));
        }
      }),
      { numRuns: 300 },
    );
    expect(voicedCases).toBeGreaterThanOrEqual(100);
    expect(fallbackCases).toBeGreaterThan(0);
  });
});
