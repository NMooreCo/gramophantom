// Property 89: Take 1 equals today's starter.
// **Validates: Requirements 6.1, 6.3, 6.4, 6.5**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildStarter } from "../../src/app/audio/starter.js";
import { CHORUS_PATTERNS, INTRO_PATTERNS, VERSE_PATTERNS, normalizeTake } from "../../src/app/audio/starterTake.js";
import { buildStarterLegacy } from "./audio/starterLegacy.js";
import { starterInputFull } from "./generators.js";

describe("P89: Take 1 equals today's starter", () => {
  it("absent, 1 and an invalid take all serialise byte for byte like the Legacy_Starter", () => {
    fc.assert(
      fc.property(starterInputFull(), (input) => {
        const legacy = JSON.stringify(buildStarterLegacy(input));
        expect(JSON.stringify(buildStarter(input))).toBe(legacy);
        expect(JSON.stringify(buildStarter({ ...input, take: 1 }))).toBe(legacy);
        for (const bad of [0, -3, 1.5, Number.NaN, 10000]) {
          expect(normalizeTake(bad)).toBe(1);
          expect(JSON.stringify(buildStarter({ ...input, take: bad }))).toBe(legacy);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("drum table index 0 equals the legacy hits", () => {
    expect(INTRO_PATTERNS[0]).toEqual([[0, 8], [], [0, 4, 8, 12], [], []]);
    expect(VERSE_PATTERNS[0]).toEqual([[0, 8], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [], []]);
    expect(CHORUS_PATTERNS[0]).toEqual([[0, 6, 8, 10], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [14], [4, 12]]);
  });
});
