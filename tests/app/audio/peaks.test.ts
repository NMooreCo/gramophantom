import { describe, expect, it } from "vitest";
import { peaksOf } from "../../../src/app/audio/peaks";

describe("peaksOf", () => {
  it("returns exactly the requested number of buckets", () => {
    const samples = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 10));
    expect(peaksOf(samples, 50)).toHaveLength(50);
    expect(peaksOf(samples, 1)).toHaveLength(1);
  });

  it("returns the requested bucket count when there are fewer samples than buckets", () => {
    expect(peaksOf([0.5, -0.25], 8)).toHaveLength(8);
  });

  it("keeps every value in [0, 1], clamping loud samples", () => {
    const peaks = peaksOf([0.2, -3, 0.9, 5, -0.4, 1], 3);
    for (const p of peaks) {
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
    expect(peaks[0]).toBe(1);
  });

  it("uses the largest absolute sample in each bucket", () => {
    expect(peaksOf([0.1, -0.5, 0.2, 0.3], 2)).toEqual([0.5, 0.3]);
  });

  it("gives zeros for silence", () => {
    expect(peaksOf(new Float32Array(500), 10)).toEqual(new Array(10).fill(0));
  });

  it("gives zeros for empty input", () => {
    expect(peaksOf([], 4)).toEqual([0, 0, 0, 0]);
  });

  it("treats non-finite samples as zero", () => {
    expect(peaksOf([NaN, Infinity, -Infinity, 0.5], 2)).toEqual([0, 0.5]);
  });

  it("returns an empty array for a bucket count that is not a positive integer", () => {
    expect(peaksOf([0.5], 0)).toEqual([]);
    expect(peaksOf([0.5], -2)).toEqual([]);
    expect(peaksOf([0.5], 2.5)).toEqual([]);
  });

  it("is deterministic", () => {
    const samples = Float32Array.from({ length: 777 }, (_, i) => Math.cos(i));
    expect(peaksOf(samples, 33)).toEqual(peaksOf(samples, 33));
  });
});
