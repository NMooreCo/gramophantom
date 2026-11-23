import { describe, expect, it } from "vitest";
import { CRATE_KEYS, SLEEVE_PATTERNS, sleeveSpec } from "../../../src/app/lib/sleeve.js";

describe("sleeveSpec", () => {
  it("gives the same sleeve for the same id twice", () => {
    expect(sleeveSpec("columbia-14093-d", "blues")).toEqual(sleeveSpec("columbia-14093-d", "blues"));
  });

  it("keeps the pattern within range", () => {
    for (const id of ["a", "b", "columbia-14093-d", "x".repeat(200)]) {
      const p = sleeveSpec(id, "blues").pattern;
      expect(Number.isInteger(p)).toBe(true);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThan(SLEEVE_PATTERNS);
    }
  });

  it("names the crate token for each known crate", () => {
    for (const key of CRATE_KEYS) expect(sleeveSpec("id", key).crateToken).toBe(`crate-${key}`);
  });

  it("falls back to crate-default for a missing or unknown crate", () => {
    expect(sleeveSpec("id", undefined).crateToken).toBe("crate-default");
    expect(sleeveSpec("id", "polka").crateToken).toBe("crate-default");
  });

  it("gives pattern 0 for an empty id", () => {
    expect(sleeveSpec("", "blues").pattern).toBe(0);
  });
});
