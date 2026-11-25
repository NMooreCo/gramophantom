// Feature: song-builder, Property 36: Quantise is total and idempotent
// **Validates: Requirements 3.12**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { quantiseToStep } from "../../src/app/audio/quantise";

const position = fc.double({ min: 0, max: 16, noNaN: true, noDefaultInfinity: true });

describe("P36 quantise", () => {
  it("returns a whole Step 0 to 15 for any position from 0 to 16", () => {
    fc.assert(
      fc.property(position, (p) => {
        const s = quantiseToStep(p);
        expect(Number.isInteger(s)).toBe(true);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(15);
        expect(Object.is(s, -0)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("returns the whole Step for a position within a quarter Step of it", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 15 }),
        fc.double({ min: -0.25, max: 0.25, noNaN: true, noDefaultInfinity: true }),
        (k, offset) => {
          const p = Math.max(0, k + offset);
          expect(quantiseToStep(p)).toBe(k);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("is idempotent", () => {
    fc.assert(
      fc.property(position, (p) => {
        const once = quantiseToStep(p);
        expect(quantiseToStep(once)).toBe(once);
      }),
      { numRuns: 200 },
    );
  });
});
