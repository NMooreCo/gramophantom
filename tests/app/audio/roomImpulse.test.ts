import { describe, it, expect } from "vitest";
import { roomImpulse, type RoomName } from "../../../src/app/audio/roomImpulse";

describe("roomImpulse examples", () => {
  it("last 5 percent is at least 60 dB below the total", () => {
    for (const room of ["parlour", "dance-hall", "picture-palace"] as const) {
      const { left, right } = roomImpulse(room, 48000);
      const start = Math.floor(left.length * 0.95);
      let tail = 0;
      let total = 0;
      for (let i = 0; i < left.length; i++) {
        const e = left[i]! ** 2 + right[i]! ** 2;
        total += e;
        if (i >= start) tail += e;
      }
      expect(10 * Math.log10(tail / total)).toBeLessThanOrEqual(-60);
    }
  });

  it("left and right differ", () => {
    const { left, right } = roomImpulse("parlour", 44100);
    let differ = false;
    for (let i = 0; i < left.length && !differ; i++) differ = left[i] !== right[i];
    expect(differ).toBe(true);
  });

  it("throws RangeError naming the argument", () => {
    expect(() => roomImpulse("cellar" as RoomName, 48000)).toThrow(RangeError);
    expect(() => roomImpulse("cellar" as RoomName, 48000)).toThrow(/room/);
    expect(() => roomImpulse("parlour", 96000)).toThrow(RangeError);
    expect(() => roomImpulse("parlour", 96000)).toThrow(/sampleRate/);
  });

  it("generates the longest room at 48 kHz within 250 ms", () => {
    roomImpulse("picture-palace", 48000); // warm up the JIT; the figure below is the best of three
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      roomImpulse("picture-palace", 48000);
      best = Math.min(best, performance.now() - t0);
    }
    console.log(`picture-palace 48 kHz generation: ${best.toFixed(1)} ms`);
    expect(best).toBeLessThan(250);
  });
});
