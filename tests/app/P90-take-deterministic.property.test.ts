// Property 90: Takes are deterministic and pure.
// **Validates: Requirements 6.7, 8.1**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildStarter } from "../../src/app/audio/starter.js";
import { starterInputFull } from "./generators.js";

describe("P90: Takes are deterministic and pure", () => {
  it("building twice gives equal Starters and leaves the input unchanged", () => {
    fc.assert(
      fc.property(starterInputFull(), fc.integer({ min: 1, max: 9999 }), (base, take) => {
        const input = { ...base, take };
        const before = structuredClone(input);
        const first = JSON.stringify(buildStarter(input));
        const second = JSON.stringify(buildStarter(input));
        expect(second).toBe(first);
        expect(input).toEqual(before);
        expect(JSON.stringify(buildStarter(structuredClone(before)))).toBe(first);
      }),
      { numRuns: 100 },
    );
  });
});
