import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { hashSeed, mulberry32 } from "../../../src/app/audio/prng";

describe("mulberry32", () => {
  it("gives the same sequence for the same seed", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
  });

  it("keeps values in [0, 1)", () => {
    fc.assert(
      fc.property(fc.integer({ min: -2147483648, max: 4294967295 }), (seed) => {
        const r = mulberry32(seed);
        for (let i = 0; i < 20; i++) {
          const v = r();
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThan(1);
        }
      }),
    );
  });

  it("pins the first outputs for seed 1", () => {
    const r = mulberry32(1);
    expect([r(), r(), r()]).toEqual(PIN_MULBERRY_1);
  });
});

describe("hashSeed", () => {
  it("is stable and a whole number in 0..4294967295", () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.string(), fc.integer()), { maxLength: 6 }), (parts) => {
        const h = hashSeed(...parts);
        expect(h).toBe(hashSeed(...parts));
        expect(Number.isInteger(h)).toBe(true);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThanOrEqual(4294967295);
      }),
    );
  });

  it("separates parts and types", () => {
    expect(hashSeed("a", "b")).not.toBe(hashSeed("ab"));
    expect(hashSeed("1")).not.toBe(hashSeed(1));
  });

  it("pins known values", () => {
    expect(hashSeed()).toBe(PIN_HASH_EMPTY);
    expect(hashSeed("Verse", 96)).toBe(PIN_HASH_VERSE);
  });
});

// mulberry32(1) first output 0.6270739405881613 matches the published reference.
const PIN_MULBERRY_1: number[] = [0.6270739405881613, 0.002735721180215478, 0.5274470399599522];
const PIN_HASH_EMPTY = 2166136261; // the FNV-1a offset basis
const PIN_HASH_VERSE = 171647918; // checked with a separate BigInt FNV-1a
