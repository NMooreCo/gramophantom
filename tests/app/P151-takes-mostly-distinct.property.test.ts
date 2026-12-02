/**
 * Feature: better-songs, Property 151: Takes of a long record are mostly distinct.
 * For Takes 1 to 8 on a record with at least 160 beats, at least 6 of the 8 Starters differ in at least
 * one Scene's passage.
 *
 * **Validates: Requirements 9.3, 9.4**
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildStarter } from "../../src/app/audio/starter";
import { starterInputLongRecord } from "./generators";

describe("P151 Takes are mostly distinct", () => {
  it("at least 6 of 8 Takes differ in some Scene's passage", () => {
    fc.assert(
      fc.property(starterInputLongRecord(), (base) => {
        const keys = new Set<string>();
        for (let take = 1; take <= 8; take++) {
          const s = buildStarter({ ...base, take });
          keys.add(JSON.stringify(s.scenes.map((sc) => sc.phrase)));
        }
        expect(keys.size).toBeGreaterThanOrEqual(6);
      }),
      { numRuns: 100 },
    );
  });
});
