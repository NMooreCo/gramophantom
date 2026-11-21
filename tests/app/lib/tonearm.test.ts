import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ARM_LENGTH,
  armAngleToward,
  DROP_THRESHOLD,
  dropsNeedle,
  INNER_ANGLE,
  OUTER_ANGLE,
  PIVOT,
  playingAngle,
  REST_ANGLE,
} from "../../../src/app/lib/tonearm.js";

const tip = (angle: number) => {
  const r = (angle * Math.PI) / 180;
  return { x: PIVOT.x - ARM_LENGTH * Math.sin(r), y: PIVOT.y + ARM_LENGTH * Math.cos(r) };
};

describe("tone arm", () => {
  it("points back at the angle it was built from", () => {
    for (const a of [REST_ANGLE, 0, OUTER_ANGLE, 22, INNER_ANGLE]) {
      expect(armAngleToward(tip(a))).toBeCloseTo(a, 6);
    }
  });

  it("stays inside what the arm can reach", () => {
    fc.assert(
      fc.property(fc.double({ min: -1000, max: 1000, noNaN: true }), fc.double({ min: -1000, max: 1000, noNaN: true }), (x, y) => {
        const a = armAngleToward({ x, y });
        expect(a).toBeGreaterThanOrEqual(REST_ANGLE);
        expect(a).toBeLessThanOrEqual(34);
      }),
    );
  });

  it("drops the needle only from the record side of the threshold", () => {
    expect(dropsNeedle(REST_ANGLE)).toBe(false);
    expect(dropsNeedle(DROP_THRESHOLD - 0.1)).toBe(false);
    expect(dropsNeedle(DROP_THRESHOLD)).toBe(true);
    expect(dropsNeedle(INNER_ANGLE)).toBe(true);
  });

  it("creeps inward as the record plays, and tolerates bad progress", () => {
    expect(playingAngle(0)).toBe(OUTER_ANGLE);
    expect(playingAngle(1)).toBe(INNER_ANGLE);
    expect(playingAngle(-3)).toBe(OUTER_ANGLE);
    expect(playingAngle(7)).toBe(INNER_ANGLE);
    expect(playingAngle(Number.NaN)).toBe(OUTER_ANGLE);
    expect(dropsNeedle(playingAngle(0))).toBe(true);
  });
});
