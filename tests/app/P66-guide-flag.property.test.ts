// P66: The guide flag never throws, whatever the storage does (first-visit R3.10, R3.18).
// **Validates: Requirements 3.10, 3.18**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { GUIDE_FLAG_KEY, guideFlagSet, setGuideFlag } from "../../src/app/lib/guideFlag.js";
import type { GuideStorage } from "../../src/app/lib/guideFlag.js";

type Behaviour = "working" | "throw-read" | "throw-write" | "throw-both" | "none";

function storeFor(b: Behaviour, seed: string | null): { store: GuideStorage | null; data: Map<string, string> } {
  const data = new Map<string, string>();
  if (seed !== null) data.set(GUIDE_FLAG_KEY, seed);
  if (b === "none") return { store: null, data };
  const boom = (): never => {
    throw new Error("blocked");
  };
  return {
    data,
    store: {
      getItem: b === "throw-read" || b === "throw-both" ? boom : (k) => data.get(k) ?? null,
      setItem: b === "throw-write" || b === "throw-both" ? boom : (k, v) => void data.set(k, v),
    },
  };
}

describe("P66 guide flag", () => {
  it("P66: reading returns a boolean and writing never throws; after a write a working store reads true", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<Behaviour>("working", "throw-read", "throw-write", "throw-both", "none"),
        fc.option(fc.string({ maxLength: 4 }), { nil: null }),
        (b, seed) => {
          const { store } = storeFor(b, seed);
          expect(typeof guideFlagSet(store)).toBe("boolean");
          expect(() => setGuideFlag(store)).not.toThrow();
          expect(typeof guideFlagSet(store)).toBe("boolean");
          if (b === "working") expect(guideFlagSet(store)).toBe(true);
          if (b === "none" || b === "throw-read" || b === "throw-both") expect(guideFlagSet(store)).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});