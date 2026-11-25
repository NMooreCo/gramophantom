// P60: The roll opens on the busiest octave (the-program R23).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { WINDOW_BASES, baseOfPitch, openWindow } from "../../src/app/audio/rollWindow.js";

describe("P60 roll window", () => {
  it("P60: the window lies in 24..108, holds at least as many notes as any other, takes the lower on a tie, and is stable", () => {
    // **Validates: Requirements 23.1, 23.2, 23.5, 23.6**
    fc.assert(
      fc.property(fc.array(fc.record({ pitch: fc.integer({ min: 24, max: 108 }) }), { maxLength: 40 }), fc.boolean(), (notes, bass) => {
        const w = openWindow(notes, bass);
        expect(openWindow(notes, bass)).toBe(w);
        expect(w).toBeGreaterThanOrEqual(24);
        expect(w + 11).toBeLessThanOrEqual(108);
        if (notes.length === 0) {
          expect(w).toBe(bass ? 36 : 60);
          return;
        }
        const count = (b: number) => notes.filter((n) => baseOfPitch(n.pitch) === b).length;
        for (const b of WINDOW_BASES) {
          expect(count(w)).toBeGreaterThanOrEqual(count(b));
          if (b < w) expect(count(b)).toBeLessThan(count(w));
        }
      }),
      { numRuns: 300 },
    );
  });
});
