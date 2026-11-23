// Unit tests for src/app/audio/playhead.ts.
import { describe, expect, it } from "vitest";
import { playheadFraction, stepColumn } from "../../../src/app/audio/playhead.js";

describe("stepColumn", () => {
  it("advances one column per sixteenth note and wraps at 16", () => {
    // 120 bpm: a sixteenth is 0.125 s.
    expect(stepColumn(0, 120)).toBe(0);
    expect(stepColumn(0.125, 120)).toBe(1);
    expect(stepColumn(1.99, 120)).toBe(15);
    expect(stepColumn(2, 120)).toBe(0);
  });

  it("is never negative zero or out of range", () => {
    expect(Object.is(stepColumn(-0, 120), 0)).toBe(true);
    expect(stepColumn(-0.125, 120)).toBe(15);
    expect(stepColumn(Number.NaN, 120)).toBe(0);
    expect(stepColumn(1, Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("playheadFraction", () => {
  it("is position over duration, clamped", () => {
    expect(playheadFraction(5, 10)).toBe(0.5);
    expect(playheadFraction(-1, 10)).toBe(0);
    expect(playheadFraction(20, 10)).toBe(1);
  });

  it("is 0 for a bad duration or position", () => {
    expect(playheadFraction(5, 0)).toBe(0);
    expect(playheadFraction(5, -2)).toBe(0);
    expect(playheadFraction(5, Number.NaN)).toBe(0);
    expect(playheadFraction(Number.NaN, 10)).toBe(0);
  });
});
