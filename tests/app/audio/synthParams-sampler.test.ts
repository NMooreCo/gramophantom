import { describe, it, expect } from "vitest";
import { paramsFor, samplerRoot } from "../../../src/app/audio/synthParams/index";
import { warbleCents, warbleDepthCents } from "../../../src/app/audio/synthParams/sampler";
import { SAMPLER_RANGES } from "../../../src/app/audio/synthParams/ranges";
import { validatePatch } from "../../../src/app/audio/patchSchema";
import type { Patch } from "../../../src/app/audio/patchSchema";
import type { RecordKey } from "../../../src/app/audio/recordKey";

function patch(over: Record<string, number> = {}): Patch {
  return {
    name: "Test",
    engine: "sampler",
    schemaVersion: 1,
    params: {
      source: 0,
      attackMs: 20,
      decayMs: 300,
      sustainPct: 70,
      releaseMs: 600,
      cutoffHz: 6000,
      resonanceDb: 2,
      startSec: 0,
      endSec: 2,
      loop: 0,
      glideMs: 0,
      warblePct: 0,
      tuneToRecord: 0,
      ...over,
    },
  };
}

const keyOf = (tonic: RecordKey["tonic"], cents = 0): RecordKey => ({ tonic, mode: "major", cents });
const ratio = (p: Patch, note: number, key: RecordKey | null): number =>
  paramsFor("sampler", p, note, key).freqs[0]!;

describe("sampler paramsFor", () => {
  it("plays the root at ratio 1 and an octave up at 2", () => {
    expect(ratio(patch(), 60, null)).toBe(1);
    expect(ratio(patch(), 72, null)).toBe(2);
  });

  it("plays a fifth up at 1.4983", () => {
    expect(Math.abs(ratio(patch(), 67, null) - 1.4983)).toBeLessThan(0.001);
  });

  it("makes the root follow the key's tonic", () => {
    expect(samplerRoot(null)).toBe(60);
    expect(samplerRoot(keyOf(7))).toBe(67);
    expect(ratio(patch(), 67, keyOf(7))).toBe(1);
    expect(ratio(patch(), 79, keyOf(7))).toBe(2);
    expect(ratio(patch(), 60, keyOf(0))).toBe(1);
  });

  it("detunes by the key's cents only when tuneToRecord is 1", () => {
    const key = keyOf(0, 50);
    const on = ratio(patch({ tuneToRecord: 1 }), 60, key);
    expect(on).toBeCloseTo(Math.pow(2, 50 / 1200), 10);
    expect(ratio(patch({ tuneToRecord: 0 }), 60, key)).toBe(1);
    // With no key, tuneToRecord on adds no detune.
    expect(ratio(patch({ tuneToRecord: 1 }), 60, null)).toBe(1);
    // Negative cents lower the ratio.
    expect(ratio(patch({ tuneToRecord: 1 }), 60, keyOf(0, -50))).toBeLessThan(1);
  });

  it("is flat at warble 0 percent and swings at 100", () => {
    expect(warbleDepthCents(0)).toBe(0);
    for (const t of [0, 0.1, 0.37, 1.5, 9]) expect(warbleCents(0, t)).toBe(0);
    expect(paramsFor("sampler", patch({ warblePct: 0 }), 60, null).extra["warbleDepthCents"]).toBe(0);
    expect(warbleDepthCents(100)).toBe(40);
  });

  it("refuses out-of-range values instead of clamping", () => {
    expect(validatePatch(patch()).ok).toBe(true);
    for (const [key, r] of Object.entries(SAMPLER_RANGES)) {
      for (const bad of [r.min - 1, r.max + 1]) {
        const res = validatePatch(patch({ [key]: bad }));
        expect(res).toEqual({ ok: false, reason: "param-out-of-range" });
      }
    }
    expect(validatePatch(patch({ warblePct: 101 }))).toEqual({ ok: false, reason: "param-out-of-range" });
    expect(validatePatch(patch({ startSec: 1, endSec: 1.005 }))).toEqual({
      ok: false,
      reason: "param-out-of-range",
    });
    expect(validatePatch(patch({ warblePct: Number.NaN })).ok).toBe(false);
  });
});
