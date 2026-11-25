// Feature: song-builder, Property 46: Patch mutation is valid, deterministic and bounded
//
// Bound notes:
//  - "At most 10 percent (small) or 30 percent (medium) of its range" applies to every setting
//    EXCEPT the sampler startSec/endSec pair. The implementation nudges that pair by a fraction of
//    the current span (not of the range) and may shift it to keep the 0.010 gap, so the pair is
//    checked separately: it stays in range and keeps the gap.
//  - Integer settings are rounded after the nudge, which can move a value by up to 0.5 beyond the
//    fraction bound; that tolerance is allowed for integer settings only.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { ENGINE_NAMES, mutatePatch, versionName } from "../../src/app/audio/mutatePatch.js";
import { PATCH_NAME_MAX, validatePatch } from "../../src/app/audio/patchSchema.js";
import { RANGES } from "../../src/app/audio/synthParams/ranges.js";
import { mutationAmount, patch } from "./generators.js";

const FRACTION = { small: 0.1, medium: 0.3 } as const;
const GAP = 0.01;
const EPS = 1e-9;

describe("P46 patch mutation is valid, deterministic and bounded", () => {
  it("P46: mutatePatch is valid, deterministic, whole, bounded and keeps identity fields", () => {
    // **Validates: Requirements 20.4, 20.5, 20.6, 20.7, 20.8, 20.9, 20.18**
    fc.assert(
      fc.property(patch(), fc.integer({ min: 0, max: 0xffffffff }), mutationAmount(), (base, seed, amount) => {
        const out = mutatePatch(base, seed, amount);
        expect(validatePatch(out).ok).toBe(true);
        expect(mutatePatch(base, seed, amount)).toEqual(out);
        expect(out.name).toBe(base.name);
        expect(out.engine).toBe(base.engine);
        expect(out.schemaVersion).toBe(base.schemaVersion);
        expect(out.params["tuneToRecord"]).toBe(base.params["tuneToRecord"]);

        const ranges = RANGES[base.engine];
        for (const [key, range] of Object.entries(ranges)) {
          const before = base.params[key];
          const after = out.params[key];
          if (before === undefined || after === undefined) continue;
          expect(after).toBeGreaterThanOrEqual(range.min);
          expect(after).toBeLessThanOrEqual(range.max);
          if (range.integer === true) expect(Number.isInteger(after)).toBe(true);
          if (key === "tuneToRecord") continue;
          const isPair = base.engine === "sampler" && (key === "startSec" || key === "endSec");
          if (isPair || amount === "wild") continue;
          const width = range.max - range.min;
          const tolerance = range.integer === true ? 0.5 : width * EPS;
          expect(Math.abs(after - before)).toBeLessThanOrEqual(FRACTION[amount] * width + tolerance);
        }

        if (base.engine === "sampler") {
          const s0 = base.params["startSec"]!;
          const e0 = base.params["endSec"]!;
          const s = out.params["startSec"]!;
          const e = out.params["endSec"]!;
          const r = ranges["startSec"]!;
          expect(s).toBeGreaterThanOrEqual(r.min);
          expect(e).toBeLessThanOrEqual(r.max);
          if (e0 - s0 >= GAP) expect(e - s).toBeGreaterThanOrEqual(GAP - EPS);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("P46: versionName is at most 32 characters, ends in ' <n>' and is not in existing", () => {
    // **Validates: Requirements 20.8, 20.9**
    fc.assert(
      fc.property(
        patch(),
        fc.array(fc.string({ maxLength: 40 }), { maxLength: 6 }),
        fc.integer({ min: 0, max: 4 }),
        (base, others, repeats) => {
          const existing = [...others];
          // Fill the first names so the counter has to move past taken numbers.
          for (let i = 0; i < repeats; i++) existing.push(versionName(base.engine, base.name, existing));
          const name = versionName(base.engine, base.name, existing);
          expect(Array.from(name).length).toBeLessThanOrEqual(PATCH_NAME_MAX);
          expect(name).toMatch(/ \d+$/);
          expect(name.startsWith(`${ENGINE_NAMES[base.engine]} – `)).toBe(true);
          expect(existing).not.toContain(name);
        },
      ),
      { numRuns: 100 },
    );
  });
});
