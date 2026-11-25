import { describe, it, expect } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets";
import { validatePatch } from "../../../src/app/audio/patchSchema";
import { paramsFor } from "../../../src/app/audio/synthParams/index";
import type { RecordKey } from "../../../src/app/audio/recordKey";

const keys: (RecordKey | null)[] = [null, { tonic: 0, mode: "major", cents: 0 }, { tonic: 11, mode: "minor", cents: -50 }];

describe("factory presets", () => {
  it("has at least 3 Sampler and 3 Theremin presets with unique ids and names", () => {
    expect(FACTORY_PRESETS.filter((p) => p.patch.engine === "sampler").length).toBeGreaterThanOrEqual(3);
    expect(FACTORY_PRESETS.filter((p) => p.patch.engine === "theremin").length).toBeGreaterThanOrEqual(3);
    expect(new Set(FACTORY_PRESETS.map((p) => p.id)).size).toBe(FACTORY_PRESETS.length);
    expect(new Set(FACTORY_PRESETS.map((p) => p.patch.name)).size).toBe(FACTORY_PRESETS.length);
  });

  it.each(["sampler", "theremin", "music-box", "parlour-organ", "ether-pad", "upright-bass"])(
    "has at least 3 %s presets, all valid",
    (engine) => {
      const mine = FACTORY_PRESETS.filter((p) => p.patch.engine === engine);
      expect(mine.length).toBeGreaterThanOrEqual(3);
      for (const p of mine) expect(validatePatch(p.patch).ok).toBe(true);
    },
  );

  it.each(FACTORY_PRESETS.map((p) => [p.id, p] as const))("%s passes validatePatch unchanged", (_id, preset) => {
    const res = validatePatch(preset.patch);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.patch).toEqual(preset.patch);
  });

  it("paramsFor returns only finite numbers for notes 24 to 108, with and without a key", () => {
    for (const { patch } of FACTORY_PRESETS) {
      for (const key of keys) {
        for (let note = 24; note <= 108; note++) {
          const v = paramsFor(patch.engine, patch, note, key);
          const nums = [
            ...v.freqs,
            ...v.gains,
            v.times.attack,
            v.times.decay,
            v.times.sustain,
            v.times.release,
            ...Object.values(v.extra),
          ];
          expect(nums.length).toBeGreaterThan(0);
          for (const n of nums) expect(Number.isFinite(n)).toBe(true);
        }
      }
    }
  });
});
