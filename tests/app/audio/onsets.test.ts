// the-program R9.8: onsets on synthetic clicks are found within 10 ms. No real record audio.
import { describe, expect, it } from "vitest";
import { findOnsets } from "../../../src/app/audio/onsets.js";
import { beatSlices, snapToZeroCrossings } from "../../../src/app/audio/slicing.js";

const SR = 48000;

function clicks(times: number[], seconds: number, noise = 0.001): Float32Array {
  const x = new Float32Array(Math.round(seconds * SR));
  let a = 12345;
  for (let i = 0; i < x.length; i++) {
    a = (a * 1664525 + 1013904223) >>> 0;
    x[i] = (a / 4294967296 - 0.5) * noise;
  }
  for (const t of times) {
    const from = Math.round(t * SR);
    for (let i = 0; i < 0.06 * SR && from + i < x.length; i++) {
      x[from + i] = (x[from + i] as number) + 0.8 * Math.exp(-i / (0.01 * SR)) * Math.sin((2 * Math.PI * 300 * i) / SR);
    }
  }
  return x;
}

describe("findOnsets", () => {
  it("finds each click within 10 ms and slices from click to click", () => {
    const times = [0.2, 0.55, 0.9, 1.3, 1.62];
    const out = findOnsets(clicks(times, 2), SR, { start: 0, end: 2 });
    expect(out).toHaveLength(times.length);
    out.forEach((s, i) => expect(Math.abs(s.start - (times[i] as number))).toBeLessThan(0.01));
    expect(out[out.length - 1]?.end).toBe(2);
  });
  it("keeps the 16 strongest of more clicks, in time order", () => {
    const times = Array.from({ length: 24 }, (_, i) => 0.1 + i * 0.15);
    const out = findOnsets(clicks(times, 4), SR, { start: 0, end: 4 });
    expect(out).toHaveLength(16);
    for (let i = 1; i < out.length; i++) expect(out[i]!.start).toBeGreaterThan(out[i - 1]!.start);
  });
  it("only looks inside the stretch", () => {
    const out = findOnsets(clicks([0.2, 0.55, 0.9, 1.3], 2), SR, { start: 0.5, end: 1.2 });
    expect(out.map((s) => Math.round(s.start * 100))).toEqual([55, 90]);
  });
});

describe("beats and the snap", () => {
  it("uses every second beat when every beat would give more than 16 slices", () => {
    const beats = Array.from({ length: 30 }, (_, i) => i * 0.5);
    const out = beatSlices({ start: 0.25, end: 14.75 }, beats);
    expect(out.length).toBeLessThanOrEqual(16);
    expect(out.length).toBeGreaterThan(8);
  });
  it("lands a boundary on a zero crossing of a sine", () => {
    const x = Float32Array.from({ length: SR }, (_, i) => Math.sin((2 * Math.PI * 100 * i) / SR + 0.3));
    const [s] = snapToZeroCrossings(x, SR, { start: 0, end: 1 }, [{ start: 0.1023, end: 0.5011 }]);
    const at = (t: number) => Math.round(t * SR);
    for (const t of [s!.start, s!.end]) {
      const i = at(t);
      expect(Math.sign(x[i - 1] as number) !== Math.sign(x[i] as number) || x[i] === 0).toBe(true);
    }
  });
});
