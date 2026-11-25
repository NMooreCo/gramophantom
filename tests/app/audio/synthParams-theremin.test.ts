import { describe, it, expect } from "vitest";
import { paramsFor } from "../../../src/app/audio/synthParams/index";
import { noteFreq } from "../../../src/app/audio/synthParams/theremin";
import { THEREMIN_RANGES } from "../../../src/app/audio/synthParams/ranges";
import { validatePatch } from "../../../src/app/audio/patchSchema";
import type { Patch } from "../../../src/app/audio/patchSchema";
import type { RecordKey } from "../../../src/app/audio/recordKey";

function patch(over: Record<string, number> = {}): Patch {
  return {
    name: "Test",
    engine: "theremin",
    schemaVersion: 1,
    params: { vibratoRateHz: 5, vibratoDepthCents: 30, portamentoMs: 200, tuneToRecord: 0, ...over },
  };
}

const key: RecordKey = { tonic: 7, mode: "minor", cents: -30 };

describe("theremin paramsFor", () => {
  it("plays A4 at 440 Hz and A5 at 880 Hz", () => {
    expect(paramsFor("theremin", patch(), 69, null).freqs[0]).toBeCloseTo(440, 9);
    expect(paramsFor("theremin", patch(), 81, null).freqs[0]).toBeCloseTo(880, 9);
    expect(noteFreq(60)).toBeCloseTo(261.6256, 3);
  });

  it("passes vibrato and portamento through, portamento in seconds", () => {
    const v = paramsFor("theremin", patch(), 69, null);
    expect(v.extra).toEqual({ vibratoRateHz: 5, vibratoDepthCents: 30, portamentoSec: 0.2 });
  });

  it("ignores the key's tonic: the frequency does not follow the key", () => {
    expect(paramsFor("theremin", patch(), 69, key).freqs[0]).toBeCloseTo(440, 9);
  });

  it("detunes by the key's cents only when tuneToRecord is 1", () => {
    const on = paramsFor("theremin", patch({ tuneToRecord: 1 }), 69, key).freqs[0]!;
    expect(on).toBeCloseTo(440 * Math.pow(2, -30 / 1200), 9);
    expect(paramsFor("theremin", patch({ tuneToRecord: 0 }), 69, key).freqs[0]).toBeCloseTo(440, 9);
    expect(paramsFor("theremin", patch({ tuneToRecord: 1 }), 69, null).freqs[0]).toBeCloseTo(440, 9);
  });

  it("refuses out-of-range values instead of clamping", () => {
    expect(validatePatch(patch()).ok).toBe(true);
    for (const [name, r] of Object.entries(THEREMIN_RANGES)) {
      for (const bad of [r.min - 1, r.max + 1]) {
        expect(validatePatch(patch({ [name]: bad }))).toEqual({ ok: false, reason: "param-out-of-range" });
      }
    }
    expect(validatePatch(patch({ tuneToRecord: 0.5 })).ok).toBe(false);
  });
});
