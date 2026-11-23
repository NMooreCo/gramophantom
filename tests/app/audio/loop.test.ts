// Unit tests for src/app/audio/loop.ts.
import { describe, expect, it } from "vitest";
import { loopBars, loopSeconds, nextBoundary } from "../../../src/app/audio/loop.js";

describe("loopBars", () => {
  it("rounds up with a minimum of 1", () => {
    // 120 bpm: a bar is 2 s.
    expect(loopBars(2, 120)).toBe(1);
    expect(loopBars(2.01, 120)).toBe(2);
    expect(loopBars(7, 120)).toBe(4);
    expect(loopBars(0.1, 120)).toBe(1);
  });
  it("gives 1 for bad input", () => {
    expect(loopBars(0, 120)).toBe(1);
    expect(loopBars(5, 0)).toBe(1);
    expect(loopBars(Number.NaN, 120)).toBe(1);
  });
  it("always holds the whole stem", () => {
    expect(loopSeconds(loopBars(9.3, 97), 97)).toBeGreaterThanOrEqual(9.3);
  });
});

describe("loopSeconds", () => {
  it("is bars times four beats at the tempo", () => {
    expect(loopSeconds(2, 120)).toBe(4);
  });
});

describe("nextBoundary", () => {
  it("returns the boundary inside the look-ahead", () => {
    expect(nextBoundary(10, 4, 13.9, 0.2)).toBe(14);
  });
  it("returns null when the boundary is past the look-ahead", () => {
    expect(nextBoundary(10, 4, 11, 0.2)).toBeNull();
  });
  it("skips boundaries already passed", () => {
    expect(nextBoundary(10, 4, 21.9, 0.2)).toBe(22);
  });
  it("returns null for bad input", () => {
    expect(nextBoundary(0, 0, 1, 1)).toBeNull();
    expect(nextBoundary(0, 4, Number.NaN, 1)).toBeNull();
  });
});
