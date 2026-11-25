import { describe, expect, it } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { mutatePatch, versionName } from "../../../src/app/audio/mutatePatch.js";
import type { Patch } from "../../../src/app/audio/patchSchema.js";

const theremin: Patch = FACTORY_PRESETS.find((f) => f.id === "theremin-gramophone-moan")!.patch;

describe("mutatePatch", () => {
  it("gives a fixed result for a fixed Theremin patch, seed and amount", () => {
    const out = mutatePatch(theremin, 12345, "medium");
    expect(out).toEqual({
      name: "Gramophone Moan",
      engine: "theremin",
      params: {
        vibratoRateHz: 8.2344511262374,
        vibratoDepthCents: 23.40513586997986,
        portamentoMs: 170.523252915591,
        tuneToRecord: 1,
      },
      schemaVersion: 1,
    });
    expect(mutatePatch(theremin, 12345, "medium")).toEqual(out);
  });

  it("leaves tuneToRecord unchanged and does not modify its input", () => {
    const before = JSON.stringify(theremin);
    for (const amount of ["small", "medium", "wild"] as const) {
      for (const seed of [1, 2, 3, 99]) {
        expect(mutatePatch(theremin, seed, amount).params.tuneToRecord).toBe(1);
      }
    }
    expect(JSON.stringify(theremin)).toBe(before);
  });
});

describe("versionName", () => {
  it("names the third version 'Theremin – Ether 3'", () => {
    expect(versionName("theremin", "Ether", ["Theremin – Ether 1", "Theremin – Ether 2"])).toBe(
      "Theremin – Ether 3",
    );
  });

  it("starts at 1 when nothing exists", () => {
    expect(versionName("theremin", "Ether", [])).toBe("Theremin – Ether 1");
  });

  it("cuts a name already at 32 characters so the result stays within 32", () => {
    const long = "A".repeat(32);
    const name = versionName("theremin", long, []);
    expect(Array.from(name)).toHaveLength(32);
    expect(name.startsWith("Theremin – A")).toBe(true);
    expect(name.endsWith(" 1")).toBe(true);
    const next = versionName("theremin", long, [name]);
    expect(Array.from(next)).toHaveLength(32);
    expect(next.endsWith(" 2")).toBe(true);
  });

  it("builds on the base of a name that is already a version", () => {
    expect(versionName("theremin", "Theremin – Ether 2", ["Theremin – Ether 1", "Theremin – Ether 2"])).toBe(
      "Theremin – Ether 3",
    );
  });
});
