import { describe, expect, it } from "vitest";
import { MAX_QUERY_UNITS, normalizeQuery } from "../../../src/app/lib/search.js";

describe("normalizeQuery", () => {
  it("trims leading and trailing whitespace", () => {
    expect(normalizeQuery("  blues  ")).toBe("blues");
    expect(normalizeQuery("\tjazz\n")).toBe("jazz");
  });

  it("keeps inner spaces", () => {
    expect(normalizeQuery(" hot  jazz ")).toBe("hot  jazz");
  });

  it("returns null for an empty string", () => {
    expect(normalizeQuery("")).toBeNull();
  });

  it("returns null for spaces only", () => {
    expect(normalizeQuery("   ")).toBeNull();
    expect(normalizeQuery(" \t\n ")).toBeNull();
  });

  it("leaves an already trimmed query unchanged", () => {
    expect(normalizeQuery("waltz")).toBe("waltz");
  });
});

describe("MAX_QUERY_UNITS", () => {
  it("is 100", () => {
    expect(MAX_QUERY_UNITS).toBe(100);
  });
});
