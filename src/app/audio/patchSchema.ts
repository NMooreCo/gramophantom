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

// ---- Patch file (R7.8 to R7.10) ----

export const PATCH_FILE_FORMAT = "gramophantom-patches";
export const PATCH_FILE_MAX_BYTES = 1_000_000;

export interface PatchFile {
  format: typeof PATCH_FILE_FORMAT;
  schemaVersion: 1;
  patches: Patch[];
}

export type PatchFileRefusal =
  | "not-json"
  | "not-object"
  | "wrong-format"
  | "bad-schema-version"
  | "too-large"
  | "bad-patch";

export type PatchFileResult =
  | { ok: true; patches: Patch[] }
  | { ok: false; reason: PatchFileRefusal };

/** The library without Factory_Presets is the caller's job; this only wraps the given Patches. */
export function exportPatchFile(patches: readonly Patch[]): PatchFile {
  return {
    format: PATCH_FILE_FORMAT,
    schemaVersion: 1,
    patches: patches.map((p) => ({
      name: p.name,
      engine: p.engine,
      params: { ...p.params },
      schemaVersion: 1,
    })),
  };
}

function utf8Size(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/**
 * Accepts the file's text (parsed here) or an already-parsed value.
 * Refuses the whole file on any fault. Never throws.
 */
export function validatePatchFile(value: unknown): PatchFileResult {
  try {
    let data: unknown = value;
    if (typeof value === "string") {
      if (utf8Size(value) > PATCH_FILE_MAX_BYTES) return { ok: false, reason: "too-large" };
      try {
        data = JSON.parse(value) as unknown;
      } catch {
        return { ok: false, reason: "not-json" };
      }
    } else if (isRecord(value)) {
      const text = JSON.stringify(value);
      if (typeof text === "string" && utf8Size(text) > PATCH_FILE_MAX_BYTES) {
        return { ok: false, reason: "too-large" };
      }
    }
    if (!isRecord(data)) return { ok: false, reason: "not-object" };
    if (data["format"] !== PATCH_FILE_FORMAT) return { ok: false, reason: "wrong-format" };
    if (data["schemaVersion"] !== 1) return { ok: false, reason: "bad-schema-version" };
    const list = data["patches"];
    if (!Array.isArray(list)) return { ok: false, reason: "bad-patch" };
    const patches: Patch[] = [];
    for (const entry of list as unknown[]) {
      const r = validatePatch(entry);
      if (!r.ok) return { ok: false, reason: "bad-patch" };
      patches.push(r.patch);
    }
    return { ok: true, patches };
  } catch {
    return { ok: false, reason: "not-object" };
  }
}

/** `<name> copy`, cut to 32 characters (R7.4). */
export function duplicatePatchName(name: string): string {
  return cutName(`${name} copy`, PATCH_NAME_MAX);
}
