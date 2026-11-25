import { describe, it, expect } from "vitest";
import { paramsFor } from "../../../src/app/audio/synthParams/index";
import { RANGES } from "../../../src/app/audio/synthParams/ranges";
import type { EngineKind } from "../../../src/app/audio/synthParams/types";
import { validatePatch } from "../../../src/app/audio/patchSchema";
import type { Patch } from "../../../src/app/audio/patchSchema";
import type { RecordKey } from "../../../src/app/audio/recordKey";

const ENGINES: EngineKind[] = ["music-box", "parlour-organ", "ether-pad", "upright-bass"];
const KEY: RecordKey = { tonic: 2, mode: "minor", cents: 23 };

function patchAt(engine: EngineKind, pick: "min" | "mid" | "max", over: Record<string, number> = {}): Patch {
  const params: Record<string, number> = {};
  for (const [name, r] of Object.entries(RANGES[engine])) {
    const v = pick === "min" ? r.min : pick === "max" ? r.max : (r.min + r.max) / 2;
    params[name] = r.integer ? Math.round(v) : v;
  }
  return { name: "T", engine, schemaVersion: 1, params: { ...params, ...over } };
}

function allNumbers(v: ReturnType<typeof paramsFor>): number[] {
  return [...v.freqs, ...v.gains, v.times.attack, v.times.decay, v.times.sustain, v.times.release, ...Object.values(v.extra)];
}

describe.each(ENGINES)("%s parameters", (engine) => {
  it("are finite numbers for notes 24 to 108 at min, mid and max settings, with and without a key", () => {
    for (const pick of ["min", "mid", "max"] as const) {
      const patch = patchAt(engine, pick, { tuneToRecord: 1 });
      expect(validatePatch(patch).ok).toBe(true);
      for (const key of [null, KEY]) {
        for (let note = 24; note <= 108; note++) {
          const nums = allNumbers(paramsFor(engine, patch, note, key));
          expect(nums.length).toBeGreaterThan(0);
          for (const n of nums) expect(Number.isFinite(n)).toBe(true);
        }
      }
    }
  });

  it("refuses values just outside each range and never clamps", () => {
    for (const [name, r] of Object.entries(RANGES[engine])) {
      const below = patchAt(engine, "mid", { [name]: r.min - 0.001 });
      const above = patchAt(engine, "mid", { [name]: r.max + 0.001 });
      for (const bad of [below, above]) {
        const res = validatePatch(bad);
        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.reason).toBe("param-out-of-range");
      }
      expect(validatePatch(patchAt(engine, "min")).ok).toBe(true);
      expect(validatePatch(patchAt(engine, "max")).ok).toBe(true);
    }
  });
});

describe("parlour-organ drawbars", () => {
  it("refuses a non-integer drawbar", () => {
    const res = validatePatch(patchAt("parlour-organ", "mid", { drawbar3: 4.5 }));
    expect(res).toEqual({ ok: false, reason: "param-out-of-range" });
  });
});

describe("known values", () => {
  it("music-box modulator is carrier times fmRatio", () => {
    const v = paramsFor("music-box", patchAt("music-box", "mid", { fmRatio: 3.5, tuneToRecord: 0 }), 69, null);
    expect(v.freqs[0]).toBeCloseTo(440, 6);
    expect(v.freqs[1]).toBeCloseTo(440 * 3.5, 6);
  });

  it("parlour-organ has 9 freqs and gains summing to at most 1", () => {
    for (const pick of ["min", "mid", "max"] as const) {
      const v = paramsFor("parlour-organ", patchAt("parlour-organ", pick, { tuneToRecord: 0 }), 60, null);
      expect(v.freqs).toHaveLength(9);
      expect(v.gains).toHaveLength(9);
      expect(v.gains.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it("ether-pad outer freqs are the note shifted by plus and minus detune cents", () => {
    const v = paramsFor("ether-pad", patchAt("ether-pad", "mid", { detuneCents: 20, tuneToRecord: 0 }), 69, null);
    expect(v.freqs[1]).toBeCloseTo(440, 6);
    expect(v.freqs[0]).toBeCloseTo(440 * Math.pow(2, -20 / 1200), 6);
    expect(v.freqs[2]).toBeCloseTo(440 * Math.pow(2, 20 / 1200), 6);
  });

  it("upright-bass second freq is half the note", () => {
    const v = paramsFor("upright-bass", patchAt("upright-bass", "mid", { tuneToRecord: 0 }), 45, null);
    expect(v.freqs[1]).toBeCloseTo(v.freqs[0]! / 2, 9);
  });

  it.each(ENGINES)("%s applies the key cents exactly once under tune-to-record", (engine) => {
    const plain = paramsFor(engine, patchAt(engine, "mid", { tuneToRecord: 0 }), 57, KEY);
    const tuned = paramsFor(engine, patchAt(engine, "mid", { tuneToRecord: 1 }), 57, KEY);
    tuned.freqs.forEach((f, i) => expect(f / plain.freqs[i]!).toBeCloseTo(Math.pow(2, 23 / 1200), 9));
  });
});
