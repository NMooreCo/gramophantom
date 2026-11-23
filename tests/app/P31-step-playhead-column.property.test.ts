// Feature: shop-redesign, Property 4: P31 - The step-grid playhead column is always a valid step and advances with time
// **Validates: Requirements 6.2, 6.5**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { playheadFraction, stepColumn } from "../../src/app/audio/playhead";
import { positionAndTempo, sessionTempo } from "./generators";

describe("P31 step playhead column", () => {
  it("is always an integer 0..15, never negative zero", () => {
    fc.assert(
      fc.property(positionAndTempo, ({ position, tempo }) => {
        const c = stepColumn(position, tempo);
        expect(Number.isInteger(c)).toBe(true);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(15);
        expect(Object.is(c, -0)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("advances one column per sixteenth note and wraps after 16", () => {
    fc.assert(
      fc.property(sessionTempo, fc.integer({ min: 0, max: 5000 }), (tempo, n) => {
        const step = 15 / tempo; // one sixteenth note in seconds
        const mid = (k: number): number => (k + 0.5) * step; // middle of step k, clear of rounding at edges
        expect(stepColumn(mid(n), tempo)).toBe(n % 16);
        expect(stepColumn(mid(n + 1), tempo)).toBe((stepColumn(mid(n), tempo) + 1) % 16);
        expect(stepColumn(mid(n + 16), tempo)).toBe(stepColumn(mid(n), tempo));
      }),
      { numRuns: 200 },
    );
  });

  it("is never negative or out of range for any finite or non-finite input", () => {
    fc.assert(
      fc.property(fc.double(), fc.double(), (p, t) => {
        const c = stepColumn(p, t);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(15);
        expect(Object.is(c, -0)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("playheadFraction stays within 0..1", () => {
    fc.assert(
      fc.property(fc.double(), fc.double(), (p, d) => {
        const f = playheadFraction(p, d);
        expect(f).toBeGreaterThanOrEqual(0);
        expect(f).toBeLessThanOrEqual(1);
      }),
      { numRuns: 200 },
    );
  });
});
