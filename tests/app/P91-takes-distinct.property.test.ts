// Property 91: Takes 1 to 8 are mostly distinct.
// **Validates: Requirements 7.3, 7.4, 8.2, 8.3**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildStarter } from "../../src/app/audio/starter.js";
import { starterInputFull } from "./generators.js";

describe("P91: Takes 1 to 8 are mostly distinct", () => {
  it("the serialized Arrangements of Takes 1 to 8 hold at least 6 distinct values", () => {
    fc.assert(
      fc.property(starterInputFull(), (base) => {
        const seen = new Set<string>();
        for (let take = 1; take <= 8; take++) {
          const s = buildStarter({ ...base, take });
          seen.add(JSON.stringify({ scenes: s.scenes, song: s.song, patches: s.patches, banks: s.banks }));
        }
        expect(seen.size).toBeGreaterThanOrEqual(6);
      }),
      { numRuns: 100 },
    );
  });
});
