// Feature: song-builder, Property 38: Scale snap stays on-scale, closest, idempotent, tie-down, total
// **Validates: Requirements 6.9**
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { scaleRows, snapToScale } from "../../src/app/audio/scale.js";
import { recordKey } from "./generators.js";

describe("P38 scale snap", () => {
  it("is on-scale, closest, idempotent, tie-down and within 0..127", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 127 }), recordKey(), (note, key) => {
        const rows = scaleRows(key);
        const out = snapToScale(note, key);
        expect(rows).toContain(out);
        expect(out).toBeGreaterThanOrEqual(0);
        expect(out).toBeLessThanOrEqual(127);
        const best = Math.min(...rows.map((r) => Math.abs(r - note)));
        expect(Math.abs(out - note)).toBe(best);
        if (rows.includes(note)) expect(out).toBe(note);
        expect(snapToScale(out, key)).toBe(out);
        // a tie goes down: no equally close scale note sits below the result
        expect(rows.some((r) => r < out && Math.abs(r - note) === best)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});
