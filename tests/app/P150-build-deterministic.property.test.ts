/**
 * Feature: better-songs, Property 150: buildStarter is deterministic and pure.
 * Same input and Take_Number give deeply equal Starters; the input is not mutated; Math.random and the
 * clock are never used.
 *
 * **Validates: Requirements 9.2, 9.6**
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { buildStarter } from "../../src/app/audio/starter";
import { starterInputWithBeatMap, starterInputNoBeatMap } from "./generators";

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as object)) deepFreeze(v);
  }
  return o;
}

describe("P150 buildStarter is deterministic", () => {
  afterEach(() => vi.restoreAllMocks());

  it("same input and Take give deeply equal Starters, without mutating input, randomness or the clock", () => {
    fc.assert(
      fc.property(
        fc.oneof(starterInputWithBeatMap(), starterInputNoBeatMap()),
        fc.integer({ min: 1, max: 8 }),
        (base, take) => {
          const input = { ...base, take };
          const before = structuredClone(input);
          const random = vi.spyOn(Math, "random");
          const now = vi.spyOn(Date, "now");
          const a = buildStarter(deepFreeze(input));
          const b = buildStarter(structuredClone(before));
          expect(random).not.toHaveBeenCalled();
          expect(now).not.toHaveBeenCalled();
          random.mockRestore();
          now.mockRestore();
          expect(b).toEqual(a);
          expect(input).toEqual(before);
        },
      ),
      { numRuns: 100 },
    );
  });
});
