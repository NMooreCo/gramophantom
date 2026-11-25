// P64: The knob scale (the-program R25).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { KNOB_KEYS, clampValue, keyStep, knobSpecFromRange, parseTyped, positionOf, valueAt } from "../../src/app/audio/knobScale.js";
import { PAD_RANGES } from "../../src/app/audio/padBank.js";
import { RANGES } from "../../src/app/audio/synthParams/ranges.js";

const specs = [
  ...Object.entries(PAD_RANGES).map(([k, r]) => knobSpecFromRange(k, r)),
  ...Object.values(RANGES).flatMap((rs) => Object.entries(rs).map(([k, r]) => knobSpecFromRange(k, r))),
].filter((s) => s.max > s.min);

describe("P64 knob scale", () => {
  it("P64: value to position and back returns the value; every key step stays in range and moves the right way", () => {
    // **Validates: Requirements 25.3, 25.6, 25.7**
    fc.assert(
      fc.property(fc.constantFrom(...specs), fc.double({ min: 0, max: 1, noNaN: true }), fc.constantFrom(...KNOB_KEYS), (spec, p, key) => {
        const v = valueAt(spec, p);
        const back = valueAt(spec, positionOf(spec, v));
        expect(Math.abs(back - v)).toBeLessThanOrEqual(spec.integer ? 0 : (spec.max - spec.min) * 1e-9 + 1e-9);
        const next = keyStep(spec, v, key);
        expect(next).toBeGreaterThanOrEqual(spec.min);
        expect(next).toBeLessThanOrEqual(spec.max);
        if (key === "Home") expect(next).toBe(spec.min);
        else if (key === "End") expect(next).toBe(spec.max);
        else if (key === "ArrowUp" || key === "ArrowRight" || key === "PageUp") expect(next).toBeGreaterThanOrEqual(v);
        else expect(next).toBeLessThanOrEqual(v);
        if (v < spec.max && (key === "ArrowUp" || key === "PageUp")) expect(next).toBeGreaterThan(v);
        if (v > spec.min && (key === "ArrowDown" || key === "PageDown")) expect(next).toBeLessThan(v);
      }),
      { numRuns: 500 },
    );
  });

  it("P64: the typed-entry parser never throws and accepts only values inside the range", () => {
    // **Validates: Requirements 25.5, 25.7**
    fc.assert(
      fc.property(fc.constantFrom(...specs), fc.oneof(fc.string(), fc.double().map(String), fc.integer().map((n) => `${n} ms`)), (spec, text) => {
        const r = parseTyped(spec, text);
        if (r !== null) {
          expect(r).toBeGreaterThanOrEqual(spec.min);
          expect(r).toBeLessThanOrEqual(spec.max);
          expect(clampValue(spec, r)).toBe(r);
        }
      }),
      { numRuns: 500 },
    );
  });
});
