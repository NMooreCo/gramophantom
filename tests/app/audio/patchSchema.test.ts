import { describe, expect, it } from "vitest";
import {
  PATCH_NAME_MAX,
  duplicatePatchName,
  validatePatch,
} from "../../../src/app/audio/patchSchema.js";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";

const base = () => structuredClone(FACTORY_PRESETS[0]!.patch) as unknown as Record<string, unknown>;
const params = (p: Record<string, unknown>) => p["params"] as Record<string, unknown>;

describe("validatePatch", () => {
  it("accepts every factory preset", () => {
    for (const f of FACTORY_PRESETS) {
      expect(validatePatch(structuredClone(f.patch))).toEqual({ ok: true, patch: f.patch });
    }
  });

  it("refuses non-objects with not-object", () => {
    for (const v of [null, undefined, 3, "x", []]) {
      expect(validatePatch(v)).toEqual({ ok: false, reason: "not-object" });
    }
  });

  it("refuses non-object params with not-object", () => {
    expect(validatePatch({ ...base(), params: [] })).toEqual({ ok: false, reason: "not-object" });
  });

  it("refuses a bad engine", () => {
    expect(validatePatch({ ...base(), engine: "kazoo" })).toEqual({ ok: false, reason: "bad-engine" });
    expect(validatePatch({ ...base(), engine: undefined })).toEqual({ ok: false, reason: "bad-engine" });
  });

  it("refuses a bad name: empty, over 32 characters, or not a string", () => {
    expect(validatePatch({ ...base(), name: "" })).toEqual({ ok: false, reason: "bad-name" });
    expect(validatePatch({ ...base(), name: "x".repeat(PATCH_NAME_MAX + 1) })).toEqual({ ok: false, reason: "bad-name" });
    expect(validatePatch({ ...base(), name: 5 })).toEqual({ ok: false, reason: "bad-name" });
    expect(validatePatch({ ...base(), name: "x".repeat(PATCH_NAME_MAX) }).ok).toBe(true);
  });

  it("refuses a bad schema version", () => {
    expect(validatePatch({ ...base(), schemaVersion: 2 })).toEqual({ ok: false, reason: "bad-schema-version" });
    expect(validatePatch({ ...base(), schemaVersion: undefined })).toEqual({ ok: false, reason: "bad-schema-version" });
  });

  it("refuses a missing param", () => {
    const p = base();
    delete params(p)["cutoffHz"];
    expect(validatePatch(p)).toEqual({ ok: false, reason: "missing-param" });
  });

  it("refuses an extra param", () => {
    const p = base();
    params(p)["bogus"] = 1;
    expect(validatePatch(p)).toEqual({ ok: false, reason: "extra-param" });
  });

  it("refuses out-of-range, non-finite, non-number and non-integer params without clamping", () => {
    for (const v of [99999, -1, Number.NaN, Number.POSITIVE_INFINITY, "5", null]) {
      const p = base();
      params(p)["cutoffHz"] = v;
      expect(validatePatch(p)).toEqual({ ok: false, reason: "param-out-of-range" });
    }
    const p = base();
    params(p)["loop"] = 0.5;
    expect(validatePatch(p)).toEqual({ ok: false, reason: "param-out-of-range" });
  });

  it("accepts values exactly on the range edges", () => {
    const p = base();
    params(p)["cutoffHz"] = 100;
    params(p)["resonanceDb"] = 20;
    expect(validatePatch(p).ok).toBe(true);
  });

  it("refuses a Sampler whose start and end are under 10 ms apart", () => {
    const p = base();
    params(p)["startSec"] = 1;
    params(p)["endSec"] = 1.005;
    expect(validatePatch(p)).toEqual({ ok: false, reason: "param-out-of-range" });
    params(p)["endSec"] = 1.01;
    expect(validatePatch(p).ok).toBe(true);
  });

  it("never throws on a hostile getter", () => {
    const hostile = {
      get engine(): never {
        throw new Error("boom");
      },
    };
    expect(validatePatch(hostile).ok).toBe(false);
  });

  it("does not modify its input", () => {
    const p = base();
    params(p)["cutoffHz"] = 99999;
    const before = JSON.stringify(p);
    validatePatch(p);
    expect(JSON.stringify(p)).toBe(before);
  });
});

describe("duplicatePatchName", () => {
  it("appends ' copy' and cuts to 32 characters", () => {
    expect(duplicatePatchName("Bell")).toBe("Bell copy");
    expect(duplicatePatchName("x".repeat(32))).toBe("x".repeat(32));
    expect(Array.from(duplicatePatchName("y".repeat(30))).length).toBe(32);
  });
});
