// Patch type and its hand-written validator (Requirement 7). Pure: no I/O, no DOM.
// The validator never throws and never clamps: a bad Patch is refused with a reason.

import { RANGES } from "./synthParams/ranges.js";
import { ENGINE_KINDS } from "./synthParams/types.js";
import type { EngineKind } from "./synthParams/types.js";

export interface Patch {
  name: string; // 1..32 characters
  engine: EngineKind;
  params: Record<string, number>;
  schemaVersion: 1;
}

export type PatchRefusal =
  | "not-json"
  | "not-object"
  | "bad-engine"
  | "bad-name"
  | "bad-schema-version"
  | "missing-param"
  | "param-out-of-range"
  | "extra-param";

export type PatchResult = { ok: true; patch: Patch } | { ok: false; reason: PatchRefusal };

export const PATCH_NAME_MAX = 32;
/** The Sampler's start and end points must be at least this far apart (R4.6). */
export const SAMPLER_MIN_RANGE_SEC = 0.01;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function has(o: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, key);
}

function isEngineKind(v: unknown): v is EngineKind {
  return typeof v === "string" && (ENGINE_KINDS as readonly string[]).includes(v);
}

function nameLength(name: string): number {
  return Array.from(name).length;
}

function cutName(name: string, max: number): string {
  return Array.from(name).slice(0, max).join("");
}

export function validatePatch(value: unknown): PatchResult {
  try {
    if (!isRecord(value)) return { ok: false, reason: "not-object" };
    const engine = value["engine"];
    if (!isEngineKind(engine)) return { ok: false, reason: "bad-engine" };
    const name = value["name"];
    if (typeof name !== "string" || nameLength(name) < 1 || nameLength(name) > PATCH_NAME_MAX) {
      return { ok: false, reason: "bad-name" };
    }
    if (value["schemaVersion"] !== 1) return { ok: false, reason: "bad-schema-version" };
    const params = value["params"];
    if (!isRecord(params)) return { ok: false, reason: "not-object" };

    const ranges = RANGES[engine];
    // Missing first, then foreign, then range, so each refusal names the first fault found.
    for (const key of Object.keys(ranges)) {
      if (!has(params, key)) return { ok: false, reason: "missing-param" };
    }
    for (const key of Object.keys(params)) {
      if (!has(ranges, key)) return { ok: false, reason: "extra-param" };
    }
    const out: Record<string, number> = {};
    for (const key of Object.keys(ranges)) {
      const v = params[key];
      const r = ranges[key]!;
      if (typeof v !== "number" || !Number.isFinite(v) || v < r.min || v > r.max) {
        return { ok: false, reason: "param-out-of-range" };
      }
      if (r.integer === true && !Number.isInteger(v)) {
        return { ok: false, reason: "param-out-of-range" };
      }
      out[key] = v;
    }
    if (engine === "sampler" && out["endSec"]! - out["startSec"]! < SAMPLER_MIN_RANGE_SEC) {
      return { ok: false, reason: "param-out-of-range" };
    }
    return { ok: true, patch: { name, engine, params: out, schemaVersion: 1 } };
  } catch {
    // A hostile getter or proxy must still not throw out of the validator.
    return { ok: false, reason: "not-object" };
  }
}

/** `<name> copy`, cut to 32 characters (R7.4). */
export function duplicatePatchName(name: string): string {
  return cutName(`${name} copy`, PATCH_NAME_MAX);
}
