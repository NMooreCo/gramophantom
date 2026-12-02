// Property 143: The drums strip never exceeds Starter_Drums_Level.
// **Validates: Requirements 5.4, 8.5**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildStarter, STARTER_DRUMS_LEVEL } from "../../src/app/audio/starter.js";
import { DEFAULT_MIX, DEFAULT_STRIP, stripOf } from "../../src/app/audio/deskModel.js";
import { starterMix } from "../../src/app/audio/starterKit.js";
import { starterInputFull, starterInputNoBeatMap, starterInputUsable } from "./generators.js";

describe("P143: The drums strip never exceeds Starter_Drums_Level", () => {
  it("starterMix sets the drums strip at the cap and nothing else", () => {
    const m = starterMix();
    expect(stripOf(m, "drums").level).toBeLessThanOrEqual(STARTER_DRUMS_LEVEL);
    expect(m.strips.length).toBe(1);
    expect(m.master).toBe(DEFAULT_MIX.master);
    expect(m.room).toBe(DEFAULT_MIX.room);
  });

  it("a usable-Beat_Map Starter sets a drums level at or below the cap", () => {
    fc.assert(
      fc.property(starterInputUsable(), fc.integer({ min: 1, max: 40 }), ({ input: base }, take) => {
        const s = buildStarter({ ...base, take });
        // The generator may trim durationSeconds so a map is unusable; that input rightly falls back.
        if (s.fallback) expect(s.mix).toEqual(DEFAULT_MIX);
        else expect(stripOf(s.mix, "drums").level).toBeLessThanOrEqual(STARTER_DRUMS_LEVEL);
      }),
      { numRuns: 100 },
    );
  });

  it("a Fallback_Starter sets no drums strip (DEFAULT_MIX)", () => {
    fc.assert(
      fc.property(starterInputNoBeatMap(), fc.integer({ min: 1, max: 40 }), (base, take) => {
        const s = buildStarter({ ...base, take });
        expect(s.fallback).toBe(true);
        expect(s.mix).toEqual(DEFAULT_MIX);
        expect(stripOf(s.mix, "drums")).toEqual(DEFAULT_STRIP);
      }),
      { numRuns: 100 },
    );
  });

  it("on any input the Starter's drums level is the cap or less, or the Mix is the default", () => {
    fc.assert(
      fc.property(starterInputFull(), fc.integer({ min: 1, max: 40 }), (base, take) => {
        const s = buildStarter({ ...base, take });
        if (s.fallback) expect(s.mix).toEqual(DEFAULT_MIX);
        else expect(stripOf(s.mix, "drums").level).toBeLessThanOrEqual(STARTER_DRUMS_LEVEL);
      }),
      { numRuns: 100 },
    );
  });
});
