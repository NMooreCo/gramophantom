// Unit tests for src/app/audio/level.ts.
import { describe, expect, it } from "vitest";
import { peakOf, sliceLevels, spanPeak } from "../../../src/app/audio/level.js";

describe("peakOf", () => {
  it("is the largest absolute sample", () => {
    expect(peakOf([0.1, -0.7, 0.3])).toBe(0.7);
  });
  it("is 0 for no samples and ignores non-finite ones", () => {
    expect(peakOf([])).toBe(0);
    expect(peakOf([0.2, Number.NaN, Number.POSITIVE_INFINITY])).toBe(0.2);
  });
});

describe("sliceLevels", () => {
  it("takes the peak over all channels of each slice", () => {
    const out = sliceLevels([
      [new Float32Array([0.1, 0.2]), new Float32Array([-0.5])],
      [new Float32Array([0, 0])],
      [],
    ]);
    expect(out).toEqual([0.5, 0, 0]);
  });
});

describe("spanPeak", () => {
  const ch = new Float32Array(10);
  ch[2] = 0.4;
  ch[8] = -0.9;

  it("reads only the span", () => {
    expect(spanPeak([ch], 10, 0, 0.5)).toBeCloseTo(0.4);
    expect(spanPeak([ch], 10, 0.5, 1)).toBeCloseTo(0.9);
  });
  it("clamps a span that runs past the samples", () => {
    expect(spanPeak([ch], 10, -5, 50)).toBeCloseTo(0.9);
  });
  it("is 0 for a bad rate or bounds", () => {
    expect(spanPeak([ch], 0, 0, 1)).toBe(0);
    expect(spanPeak([ch], 10, Number.NaN, 1)).toBe(0);
  });
});
