// Patch mutation and version naming (Requirement 20). Pure: no DOM, I/O, clock or Math.random.

import { mulberry32 } from "./prng.js";
import { PATCH_NAME_MAX, SAMPLER_MIN_RANGE_SEC, validatePatch } from "./patchSchema.js";
import type { Patch } from "./patchSchema.js";
import { RANGES } from "./synthParams/ranges.js";
import type { EngineKind } from "./synthParams/types.js";

export type MutationAmount = "small" | "medium" | "wild";

/** Display names of the engines, as used in version names (R20.8). */
export const ENGINE_NAMES: Readonly<Record<EngineKind, string>> = {
  sampler: "Sampler",
  theremin: "Theremin",
  "music-box": "Music box",
  "parlour-organ": "Parlour organ",
  "ether-pad": "Ether pad",
  "upright-bass": "Upright bass",
};

const FRACTION: Readonly<Record<"small" | "medium", number>> = { small: 0.1, medium: 0.3 };

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** The sampler pair: nudged together by the current span, kept at least 0.010 apart. */
function mutatePair(
  start: number,
  end: number,
  r1: number,
  r2: number,
  fraction: number,
  min: number,
  max: number,
): [number, number] {
  const span = end - start;
  if (!(span >= SAMPLER_MIN_RANGE_SEC)) return [start, end];
  let s = clamp(start + (r1 * 2 - 1) * fraction * span, min, max);
  let e = clamp(end + (r2 * 2 - 1) * fraction * span, min, max);
  if (e < s) [s, e] = [e, s];
  if (e - s < SAMPLER_MIN_RANGE_SEC) {
    if (s + SAMPLER_MIN_RANGE_SEC <= max) e = s + SAMPLER_MIN_RANGE_SEC;
    else {
      e = max;
      s = max - SAMPLER_MIN_RANGE_SEC;
    }
  }
  return [s, e];
}

export function mutatePatch(patch: Patch, seed: number, amount: MutationAmount): Patch {
  const ranges = RANGES[patch.engine];
  const rand = mulberry32(seed);
  const base = patch.params;
  const out: Record<string, number> = { ...base };
  const draws: Record<string, number> = {};
  for (const key of Object.keys(ranges)) draws[key] = rand();

  for (const key of Object.keys(ranges)) {
    const range = ranges[key]!;
    const old = base[key];
    if (key === "tuneToRecord" || old === undefined) continue;
    if (patch.engine === "sampler" && (key === "startSec" || key === "endSec")) continue;
    const r = draws[key]!;
    let v: number;
    if (amount === "wild") v = range.min + r * (range.max - range.min);
    else v = old + (r * 2 - 1) * FRACTION[amount] * (range.max - range.min);
    v = clamp(v, range.min, range.max);
    if (range.integer === true) v = clamp(Math.round(v), range.min, range.max);
    out[key] = v;
  }

  if (patch.engine === "sampler") {
    const sr = ranges["startSec"]!;
    const start = base["startSec"];
    const end = base["endSec"];
    if (start !== undefined && end !== undefined) {
      const fraction = amount === "wild" ? 1 : FRACTION[amount];
      const [s, e] = mutatePair(
        start,
        end,
        draws["startSec"]!,
        draws["endSec"]!,
        fraction,
        sr.min,
        sr.max,
      );
      out["startSec"] = s;
      out["endSec"] = e;
    }
  }

  const candidate: Patch = {
    name: patch.name,
    engine: patch.engine,
    params: out,
    schemaVersion: 1,
  };
  if (validatePatch(candidate).ok) return candidate;

  // Fallback: keep any setting that breaks validation at its base value.
  const safe: Record<string, number> = { ...out };
  for (const key of Object.keys(ranges)) {
    if (base[key] === undefined) continue;
    if (!validatePatch({ ...candidate, params: safe }).ok) safe[key] = base[key]!;
    else break;
  }
  const fallback: Patch = { ...candidate, params: safe };
  if (validatePatch(fallback).ok) return fallback;
  return { ...patch, params: { ...base } };
}

function cutChars(text: string, max: number): string {
  return Array.from(text).slice(0, Math.max(0, max)).join("");
}

export function versionName(
  engine: EngineKind,
  baseName: string,
  existing: readonly string[],
): string {
  const engineName = ENGINE_NAMES[engine];
  const prefix = `${engineName} – `;
  let base = baseName.startsWith(prefix) ? baseName.slice(prefix.length) : baseName;
  base = base.replace(/ \d+$/, "");
  if (base.length === 0) base = engineName;
  const taken = new Set(existing);
  for (let n = 1; ; n++) {
    const suffix = ` ${n}`;
    const room = PATCH_NAME_MAX - Array.from(prefix).length - Array.from(suffix).length;
    const name = `${prefix}${cutChars(base, room)}${suffix}`;
    if (!taken.has(name)) return name;
  }
}
