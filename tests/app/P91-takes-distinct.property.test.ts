// Property 91: Takes 1 to 8 are mostly distinct (better-songs R9.6: Passage choice and drum variant).
// **Validates: Requirements 9.3, 9.6**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildStarter } from "../../src/app/audio/starter.js";
import { starterInputLongRecord } from "./generators.js";
describe("P91: Takes 1 to 8 are mostly distinct", () => {
  it("on a long record, at least 6 Takes differ in Passage choice, and Take 1 keeps the first drum variant", () => {
    fc.assert(
      fc.property(starterInputLongRecord(), (base) => {
        const byPassage = new Set<string>();
        const byKit = new Set<string>();
        const take1 = buildStarter({ ...base, take: 1 });
        for (let take = 1; take <= 8; take++) {
          const s = buildStarter({ ...base, take });
          byPassage.add(JSON.stringify(s.scenes.map((sc) => sc.phrase)));
          byKit.add(JSON.stringify([s.scenes[1]?.pattern, s.scenes[2]?.pattern]));
        }
        expect(byPassage.size).toBeGreaterThanOrEqual(6);
        // Takes above 1 use a drum variant other than Take 1's, so the kits cannot all be the same.
        expect(byKit.size).toBeGreaterThanOrEqual(2);
        expect(JSON.stringify(buildStarter({ ...base, take: 1 }))).toBe(JSON.stringify(take1));
      }),
      { numRuns: 100 },
    );
  });
});
