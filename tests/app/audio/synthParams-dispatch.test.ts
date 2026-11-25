import { describe, it, expect } from "vitest";
import { paramsFor } from "../../../src/app/audio/synthParams/index";
import { RANGES } from "../../../src/app/audio/synthParams/ranges";
import { ENGINE_KINDS } from "../../../src/app/audio/synthParams/types";
import type { EngineKind } from "../../../src/app/audio/synthParams/types";
import type { Patch } from "../../../src/app/audio/patchSchema";
import type { RecordKey } from "../../../src/app/audio/recordKey";

const NEW_KINDS: EngineKind[] = ["music-box", "parlour-organ", "ether-pad", "upright-bass"];
const key: RecordKey = { tonic: 0, mode: "major", cents: -40 };

/** A patch with every param at the middle of its range (rounded for integers). */
function patchFor(engine: EngineKind, tune: 0 | 1): Patch {
  const params: Record<string, number> = {};
  for (const [name, r] of Object.entries(RANGES[engine])) {
    const mid = (r.min + r.max) / 2;
    params[name] = r.integer ? Math.round(mid) : mid;
  }
  params["tuneToRecord"] = tune;
  return { name: "Test", engine, schemaVersion: 1, params };
}

describe("paramsFor dispatch", () => {
  it("answers all six Engine_Kinds without refusing", () => {
    for (const kind of ENGINE_KINDS) {
      const v = paramsFor(kind, patchFor(kind, 0), 60, null);
      expect(v.freqs.length).toBeGreaterThan(0);
    }
  });

  it.each(NEW_KINDS)("%s detunes every frequency by the key's cents only when tuneToRecord is 1", (kind) => {
    const off = paramsFor(kind, patchFor(kind, 0), 60, key).freqs;
    const none = paramsFor(kind, patchFor(kind, 0), 60, null).freqs;
    const on = paramsFor(kind, patchFor(kind, 1), 60, key).freqs;
    expect(off).toEqual(none);
    expect(on).toHaveLength(off.length);
    on.forEach((f, i) => expect(f).toBeCloseTo(off[i]! * Math.pow(2, -40 / 1200), 9));
  });
});
