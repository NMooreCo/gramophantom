// Feature: better-songs, Property 135: The Chorus prefers the loudest voiced passage after the verse
// **Validates: Requirements 2.5, 2.6, 2.10**
import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { assignRoles, hasRoom } from "../../src/app/audio/starterRoles.js";
import { hasCompletion, pairwiseDisjoint, rolesCase, rngOf, spansOverlap } from "./roles-gen.js";

const mean = (c: { voiceMean: number; bandMean: number }): number => (c.voiceMean + c.bandMean) / 2;

describe("P135 The Chorus prefers the loudest voiced passage after the verse", () => {
  it("takes the loudest voiced Passage that starts after the Verse ends, else the next Passage after it (subject to the non-overlap rule when there is Room)", () => {
    let voicedCases = 0;
    let fallbackCases = 0;
    let roomCases = 0;
    fc.assert(
      fc.property(rolesCase, ({ candidates, seed }) => {
        const roles = assignRoles(candidates, true, rngOf(seed));
        const same = (a: { startBeat: number; endBeat: number }, b: { startBeat: number; endBeat: number }): boolean =>
          a.startBeat === b.startBeat && a.endBeat === b.endBeat;
        const room = hasRoom(candidates);
        if (room) {
          roomCases++;
          expect(pairwiseDisjoint([roles.intro, roles.verse, roles.chorus, roles.break])).toBe(true);
        }
        const after = candidates.filter((c) => c.passage.startBeat >= roles.verse.endBeat);
        const voiced = after.filter((c) => !c.everyVoiceBarQuiet);
        // The Intro is placed before the Chorus and keeps its Passage. With Room, a Chorus must also sit
        // beside the Verse and Intro and leave a Passage for the Break (R2.10).
        const open = (list: typeof after) =>
          list.filter(
            (c) =>
              !same(c.passage, roles.intro) &&
              (!room ||
                (!spansOverlap(c.passage, roles.verse) &&
                  !spansOverlap(c.passage, roles.intro) &&
                  hasCompletion(candidates, [roles.verse, roles.intro, c.passage], 1))),
          );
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
    expect(roomCases).toBeGreaterThan(0);
  });
});
