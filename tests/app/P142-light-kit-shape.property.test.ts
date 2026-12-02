// Property 142: Drum patterns follow the Light_Kit shape.
// **Validates: Requirements 5.1, 5.2, 5.3, 5.4**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildStarter } from "../../src/app/audio/starter.js";
import { LIGHT_KIT_VARIANTS, lightKitPattern, lightKitVariant } from "../../src/app/audio/starterKit.js";
import { DRUM_VOICES, STEPS } from "../../src/app/audio/grid.js";
import type { Pattern } from "../../src/app/audio/grid.js";
import { starterInputFull, starterInputNoBeatMap, starterInputUsable } from "./generators.js";

const stepsOf = (p: Pattern, voice: (typeof DRUM_VOICES)[number]): number[] => {
  const row = p[DRUM_VOICES.indexOf(voice)] as readonly boolean[];
  return row.flatMap((on, s) => (on ? [s] : []));
};

/** Asserts the Light_Kit shape for one Role's pattern. */
function checkShape(p: Pattern, role: "intro" | "verse" | "chorus" | "break"): void {
  expect(p.length).toBe(DRUM_VOICES.length);
  for (const row of p) expect(row.length).toBe(STEPS);
  expect(stepsOf(p, "open-hat")).toEqual([]);
  expect(stepsOf(p, "clap")).toEqual([]);
  if (role === "intro" || role === "break") {
    for (const row of p) expect(row.some(Boolean)).toBe(false);
    return;
  }
  const kicks = stepsOf(p, "kick");
  const allowed = role === "chorus" ? [0, 8, 10] : [0, 8];
  for (const s of kicks) expect(allowed).toContain(s);
  for (const s of stepsOf(p, "snare")) expect([4, 12]).toContain(s);
  for (const s of stepsOf(p, "closed-hat")) expect(s % 2).toBe(0);
}

const ROLE_OF_SCENE = ["intro", "verse", "chorus", "break"] as const;

describe("P142: Drum patterns follow the Light_Kit shape", () => {
  it("every table variant keeps the shape, with at least 4 variants", () => {
    expect(LIGHT_KIT_VARIANTS.length).toBeGreaterThanOrEqual(4);
    for (let v = 0; v < LIGHT_KIT_VARIANTS.length; v++) {
      for (const role of ROLE_OF_SCENE) checkShape(lightKitPattern(role, v), role);
    }
  });

  it("any variant number and any take or seed give a shaped pattern, and Take 1 is variant 0", () => {
    fc.assert(
      fc.property(fc.integer({ min: -1000, max: 1000 }), fc.integer({ min: 1, max: 500 }), fc.integer({ min: 0, max: 0xffffffff }), (v, take, seed) => {
        for (const role of ROLE_OF_SCENE) checkShape(lightKitPattern(role, v), role);
        const chosen = lightKitVariant(take, seed);
        expect(chosen).toBeGreaterThanOrEqual(0);
        expect(chosen).toBeLessThan(LIGHT_KIT_VARIANTS.length);
        expect(lightKitVariant(1, seed)).toBe(0);
      }),
      { numRuns: 100 },
    );
  });

  it("buildStarter's four Scenes follow the shape on any input and any Take", () => {
    fc.assert(
      fc.property(starterInputFull(), fc.integer({ min: 1, max: 40 }), (base, take) => {
        const s = buildStarter({ ...base, take });
        expect(s.scenes.length).toBe(4);
        s.scenes.forEach((scene, i) => checkShape(scene.pattern, ROLE_OF_SCENE[i] as (typeof ROLE_OF_SCENE)[number]));
      }),
      { numRuns: 100 },
    );
  });

  it("a usable Beat_Map gives a Light_Kit from the table, in every Scene", () => {
    fc.assert(
      fc.property(starterInputUsable(), fc.integer({ min: 1, max: 40 }), ({ input: base }, take) => {
        const s = buildStarter({ ...base, take });
        if (s.fallback) return; // an input the generator made unusable rightly falls back
        const matches = LIGHT_KIT_VARIANTS.some((_, v) =>
          ROLE_OF_SCENE.every((role, i) => JSON.stringify(s.scenes[i]?.pattern) === JSON.stringify(lightKitPattern(role, v))),
        );
        expect(matches).toBe(true);
        if (take === 1) {
          ROLE_OF_SCENE.forEach((role, i) => expect(s.scenes[i]?.pattern).toEqual(lightKitPattern(role, 0)));
        }
      }),
      { numRuns: 100 },
    );
  });

  it("with no Beat_Map the Fallback_Starter's patterns keep the shape (Intro and Break empty)", () => {
    fc.assert(
      fc.property(starterInputNoBeatMap(), fc.integer({ min: 1, max: 40 }), (base, take) => {
        const s = buildStarter({ ...base, take });
        expect(s.fallback).toBe(true);
        s.scenes.forEach((scene, i) => checkShape(scene.pattern, ROLE_OF_SCENE[i] as (typeof ROLE_OF_SCENE)[number]));
      }),
      { numRuns: 100 },
    );
  });
});
