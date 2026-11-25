import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { panGains } from "../../src/app/audio/panLaw";
import { pan } from "./desk-generators";

const SQRT2 = Math.SQRT2;
const RUNS = { numRuns: 200 };

describe("P100: the pan law is equal-power, monotonic and mirrored", () => {
  /** **Validates: Requirements 5.3, 5.4, 5.12** */
  it("gains lie in 0..sqrt2 and their squares sum to 2", () => {
    fc.assert(
      fc.property(pan(), (p) => {
        const { left, right } = panGains(p);
        expect(left).toBeGreaterThanOrEqual(0);
        expect(left).toBeLessThanOrEqual(SQRT2 + 1e-12);
        expect(right).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(SQRT2 + 1e-12);
        expect(Math.abs(left * left + right * right - 2)).toBeLessThanOrEqual(1e-9);
      }),
      RUNS,
    );
  });

  /** **Validates: Requirements 5.3, 5.4, 5.12** */
  it("left never rises and right never falls as Pan rises", () => {
    fc.assert(
      fc.property(fc.integer({ min: -100, max: 99 }), (p) => {
        const a = panGains(p);
        const b = panGains(p + 1);
        expect(b.left).toBeLessThanOrEqual(a.left);
        expect(b.right).toBeGreaterThanOrEqual(a.right);
      }),
      RUNS,
    );
  });

  /** **Validates: Requirements 5.3, 5.4, 5.12** */
  it("is mirrored: left at p equals right at -p", () => {
    fc.assert(
      fc.property(pan(), (p) => {
        expect(Math.abs(panGains(p).left - panGains(-p).right)).toBeLessThanOrEqual(1e-9);
        expect(Math.abs(panGains(p).right - panGains(-p).left)).toBeLessThanOrEqual(1e-9);
      }),
      RUNS,
    );
  });

  describe("examples", () => {
    it("is (1, 1) at centre", () => {
      expect(panGains(0)).toEqual({ left: 1, right: 1 });
    });
    it("has left 0 at 100", () => {
      const g = panGains(100);
      expect(g.left).toBe(0);
      expect(g.right).toBeCloseTo(SQRT2, 12);
    });
    it("has right 0 at -100", () => {
      const g = panGains(-100);
      expect(g.right).toBe(0);
      expect(g.left).toBeCloseTo(SQRT2, 12);
    });
    it("treats NaN as centre", () => {
      expect(panGains(Number.NaN)).toEqual({ left: 1, right: 1 });
    });
    it("clamps out-of-range input", () => {
      expect(panGains(250)).toEqual(panGains(100));
      expect(panGains(-250)).toEqual(panGains(-100));
      expect(panGains(Infinity)).toEqual(panGains(100));
      expect(panGains(-Infinity)).toEqual(panGains(-100));
    });
  });
});
