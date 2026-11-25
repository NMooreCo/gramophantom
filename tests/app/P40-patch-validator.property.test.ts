// Feature: song-builder, Property 40: Patch validator never throws and patches round-trip
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { validatePatch } from "../../src/app/audio/patchSchema.js";
import { patch } from "./generators.js";

describe("P40: Patch validator never throws and patches round-trip", () => {
  /** **Validates: Requirements 7.7, 7.10** */
  it("P40: any value yields a valid Patch or a refusal, never a throw", () => {
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.jsonValue()), (value) => {
        const r = validatePatch(value);
        if (r.ok) {
          expect(r.patch.schemaVersion).toBe(1);
          expect(r.patch.name.length).toBeGreaterThan(0);
        } else {
          expect(typeof r.reason).toBe("string");
        }
      }),
      { numRuns: 200 },
    );
  });

  /** **Validates: Requirements 7.7, 7.10** */
  it("P40: stringify, parse, validate returns an equal Patch", () => {
    fc.assert(
      fc.property(patch(), (p) => {
        const r = validatePatch(JSON.parse(JSON.stringify(p)));
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.patch).toEqual(p);
      }),
      { numRuns: 200 },
    );
  });
});
