// Unit tests for src/app/audio/loudness.ts.
// Validates: Requirements 2.1, 2.2
import { describe, expect, it } from "vitest";
import {
  VOICE_PRESENT_FRACTION,
  barRms,
  beatEnergies,
  isVoicedBar,
  loudnessProfile,
  percentile90,
} from "../../../src/app/audio/loudness.js";

const RATE = 8000;
/** Beats every half second: 0, 0.5, ... 4 (eight intervals). 440 Hz gives whole cycles per interval. */
const BEATS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4];

function sine(amplitude: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i++) out[i] = amplitude * Math.sin((2 * Math.PI * 440 * i) / RATE);
  return out;
}

describe("beatEnergies", () => {
  it("gives amplitude squared over two for a whole-cycle sine in every interval", () => {
    const e = beatEnergies(sine(0.5, 4), RATE, BEATS);
    expect(e).toHaveLength(8);
    for (const v of e) expect(v).toBeCloseTo(0.125, 6);
  });

  it("gives exactly 0 for silence", () => {
    const e = beatEnergies(new Float32Array(4 * RATE), RATE, BEATS);
    expect(e).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("gives a constant signal its square", () => {
    const e = beatEnergies(new Float32Array(4 * RATE).fill(0.5), RATE, BEATS);
    for (const v of e) expect(v).toBeCloseTo(0.25, 9);
  });

  it("gives 0 to an interval outside the samples, and an empty list for fewer than two beats", () => {
    expect(beatEnergies(sine(0.5, 1), RATE, [0, 0.5, 5, 6])).toEqual([expect.closeTo(0.125, 6), expect.closeTo(0.125, 6), 0]);
    expect(beatEnergies(sine(0.5, 1), RATE, [0])).toEqual([]);
  });
});

describe("barRms", () => {
  it("equals the root of the mean of the four beat energies", () => {
    const energies = [1, 4, 9, 16, 25];
    expect(barRms(energies, 0)).toBeCloseTo(Math.sqrt((1 + 4 + 9 + 16) / 4), 12);
    expect(barRms(energies, 1)).toBeCloseTo(Math.sqrt((4 + 9 + 16 + 25) / 4), 12);
  });

  it("is amplitude over root two for a sine bar", () => {
    const e = beatEnergies(sine(0.5, 4), RATE, BEATS);
    expect(barRms(e, 2)).toBeCloseTo(0.5 / Math.SQRT2, 6);
  });

  it("is 0 for silence and for a bar that does not fit", () => {
    expect(barRms([0, 0, 0, 0], 0)).toBe(0);
    expect(barRms([1, 1, 1, 1], 1)).toBe(0);
    expect(barRms([1, 1, 1, 1], -1)).toBe(0);
    expect(barRms([1, 1, 1, 1], 0.5)).toBe(0);
  });
});

describe("loudnessProfile", () => {
  it("has one entry per possible bar start, each equal to barRms", () => {
    const energies = [1, 4, 9, 16, 25, 36];
    const p = loudnessProfile(energies);
    expect(p).toHaveLength(3);
    p.forEach((v, i) => expect(v).toBe(barRms(energies, i)));
  });

  it("is empty when fewer than four beat energies exist", () => {
    expect(loudnessProfile([1, 2, 3])).toEqual([]);
    expect(loudnessProfile([])).toEqual([]);
  });
});

describe("percentile90", () => {
  it("is 0 for an empty profile", () => {
    expect(percentile90([])).toBe(0);
  });

  it("takes the nearest-rank 90th percentile of an unsorted profile", () => {
    const profile = [10, 1, 5, 2, 9, 3, 8, 4, 7, 6];
    expect(percentile90(profile)).toBe(9);
    expect(profile[0]).toBe(10);
  });

  it("is the single value of a one-entry profile", () => {
    expect(percentile90([0.3])).toBe(0.3);
  });

  it("is 0 for the profile of a silent lane", () => {
    expect(percentile90(loudnessProfile(new Array(12).fill(0)))).toBe(0);
  });
});

describe("isVoicedBar", () => {
  it("uses a fraction of 0.35", () => {
    expect(VOICE_PRESENT_FRACTION).toBe(0.35);
  });

  it("is voiced exactly at 0.35 of the 90th percentile", () => {
    expect(isVoicedBar(0.35, 1)).toBe(true);
    expect(isVoicedBar(0.7, 2)).toBe(true);
  });

  it("is not voiced just below the boundary, and is voiced just above", () => {
    expect(isVoicedBar(0.35 - 1e-9, 1)).toBe(false);
    expect(isVoicedBar(0.35 + 1e-9, 1)).toBe(true);
  });

  it("never calls a silent bar voiced, even when the whole lane is silent", () => {
    expect(isVoicedBar(0, 0)).toBe(false);
    expect(isVoicedBar(0, 1)).toBe(false);
  });

  it("calls any sound voiced when the lane's 90th percentile is 0", () => {
    expect(isVoicedBar(1e-6, 0)).toBe(true);
  });
});
