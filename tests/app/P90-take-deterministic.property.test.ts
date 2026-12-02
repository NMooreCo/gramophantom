// Property 90: Takes are deterministic and pure (better-songs R9.4: P150 restated for the new Starter shape).
// **Validates: Requirements 9.2, 9.4**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildStarter } from "../../src/app/audio/starter.js";
import { starterInputNoBeatMap, starterInputWithBeatMap } from "./generators.js";
describe("P90: Takes are deterministic and pure", () => {
  it("building twice gives equal Starters (scenes, song, patches, banks, mix, tempo, fallback) and leaves the input unchanged", () => {
    fc.assert(
      fc.property(fc.oneof(starterInputWithBeatMap(), starterInputNoBeatMap()), fc.integer({ min: 1, max: 9999 }), (base, take) => {
        const input = { ...base, take };
        const before = structuredClone(input);
        const first = buildStarter(input);
        const second = buildStarter(input);
        expect(JSON.stringify(second)).toBe(JSON.stringify(first));
        for (const k of ["scenes", "song", "patches", "banks", "mix", "tempo", "fallback"] as const) {
          expect(second[k]).toEqual(first[k]);
        }
        expect(first.patches).toEqual([]);
        expect(input).toEqual(before);
        expect(JSON.stringify(buildStarter(structuredClone(before)))).toBe(JSON.stringify(first));
      }),
      { numRuns: 100 },
    );
  });
});
