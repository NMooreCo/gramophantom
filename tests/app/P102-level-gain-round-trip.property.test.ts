import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  gainToLevel,
  levelToGain,
  peakGuard,
  peakGuardCommon,
} from "../../src/app/audio/level.js";
import { level } from "./desk-generators.js";

describe("P102 level-to-gain and gain-to-level round trip", () => {
  it("round-trips every Level stop within 0.01 dB", () => {
    // **Validates: Requirements 5.6, 5.14**
    fc.assert(
      fc.property(level(), (db) => {
        if (db === Number.NEGATIVE_INFINITY) {
          expect(levelToGain(db)).toBe(0);
          expect(gainToLevel(0)).toBe(Number.NEGATIVE_INFINITY);
          return;
        }
        expect(Math.abs(gainToLevel(levelToGain(db)) - db)).toBeLessThanOrEqual(0.01);
      }),
      { numRuns: 200 },
    );
  });

  it("maps -Infinity to gain 0 and gain 0 to -Infinity", () => {
    expect(levelToGain(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(gainToLevel(0)).toBe(Number.NEGATIVE_INFINITY);
  });

  it("maps the ends and unity as expected", () => {
    expect(levelToGain(0)).toBe(1);
    expect(gainToLevel(1)).toBe(0);
    expect(gainToLevel(levelToGain(-60))).toBeCloseTo(-60, 2);
    expect(gainToLevel(levelToGain(6))).toBeCloseTo(6, 2);
  });
});

describe("peakGuardCommon examples", () => {
  it("equals peakGuard on one channel", () => {
    const samples = [0.2, -1.5, 0.9, 0.4];
    const a = peakGuard(samples);
    const b = peakGuardCommon([samples]);
    expect(b.gainDb).toBe(a.gainDb);
    expect(Array.from(b.channels[0]!)).toEqual(Array.from(a.samples));
  });

  it("keeps the left to right ratio of two channels", () => {
    const left = [1.6, -0.8, 0.4];
    const right = [0.8, -0.4, 0.2];
    const out = peakGuardCommon([left, right]);
    expect(out.gainDb).toBeLessThan(0);
    for (let i = 0; i < left.length; i += 1) {
      expect(out.channels[0]![i]! / out.channels[1]![i]!).toBeCloseTo(left[i]! / right[i]!, 5);
    }
  });
});
