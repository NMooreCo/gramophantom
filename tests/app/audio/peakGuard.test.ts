import { describe, expect, it } from "vitest";
import { peakGuard } from "../../../src/app/audio/level.js";

const dbOf = (x: number) => 20 * Math.log10(x);
const peak = (s: Float32Array) => s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe("peakGuard", () => {
  it("attenuates a signal above -1 dBFS to -1 dBFS within 0.01 dB", () => {
    for (const amp of [0.95, 1, 1.5, 4]) {
      const r = peakGuard([0, amp, -amp / 2, 0.1]);
      expect(Math.abs(dbOf(peak(r.samples)) - -1)).toBeLessThan(0.01);
      expect(r.gainDb).toBeLessThan(0);
    }
  });

  it("returns a quieter signal unchanged with gain 0 dB", () => {
    const input = new Float32Array([0, 0.25, -0.5, 0.8]);
    const r = peakGuard(input);
    expect(Array.from(r.samples)).toEqual(Array.from(input));
    expect(r.gainDb).toBe(0);
    expect(r.samples).not.toBe(input);
  });

  it("never boosts, and does not touch its input", () => {
    const input = new Float32Array([2, -1]);
    peakGuard(input);
    expect(Array.from(input)).toEqual([2, -1]);
    expect(peakGuard([0.01]).gainDb).toBe(0);
  });

  it("honours a custom ceiling", () => {
    const r = peakGuard([1], -6);
    expect(Math.abs(dbOf(peak(r.samples)) - -6)).toBeLessThan(0.01);
  });

  it("turns non-finite samples into 0 and handles silence", () => {
    expect(Array.from(peakGuard([Number.NaN, Number.POSITIVE_INFINITY, 0.5]).samples)).toEqual([0, 0, 0.5]);
    expect(peakGuard([]).gainDb).toBe(0);
  });
});
