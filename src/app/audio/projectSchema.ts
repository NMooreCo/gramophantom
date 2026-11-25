// The saved Project file: validation, parsing and serialising (Requirements 12.6, 12.8, 12.10, 12.13, 12.14).
// Pure: no I/O, no clock, no DOM. Every validator returns a result and never throws.
//
// Embedded patches: `patches: { id: string; patch: Patch }[]`. Ids are unique. Every part's patchId
// must be a factory preset id or an embedded id; otherwise the Project is refused as "field-out-of-range".

import { FACTORY_PRESETS } from "./factoryPresets.js";
import { validatePatch } from "./patchSchema.js";
import type { Patch } from "./patchSchema.js";
import { SCENE_SLOTS, validateScene } from "./sceneModel.js";
import type { Scene } from "./sceneModel.js";
import { MAX_SECTIONS, MAX_TOTAL_BARS, isValidSectionLength } from "./songTimeline.js";
import type { SectionOverrides, Song } from "./songTimeline.js";

export const PROJECT_FORMAT = "gramophantom-project";
export const PROJECT_SCHEMA_VERSION = 1;
export const MAX_PROJECT_BYTES = 1024 * 1024;
export const MIN_TEMPO = 60;
export const MAX_TEMPO = 180;
export const MAX_PATCH_ID = 64;

export interface EmbeddedPatch {
  id: string;
  patch: Patch;
}

export interface ProjectFile {
  format: typeof PROJECT_FORMAT;
  schemaVersion: 1;
  recordId: string;
  tempo: number;
  scenes: (Scene | null)[]; // exactly 8
  song: Song;
  patches: EmbeddedPatch[];
}

export type ProjectRefusal =
  | "not-json"
  | "not-object"
  | "bad-format"
  | "bad-schema-version"
  | "record-id-mismatch"
  | "too-large"
  | "field-out-of-range";

export type ProjectResult =
  | { ok: true; project: ProjectFile }
  | { ok: false; reason: ProjectRefusal; message: string };

function refuse(reason: ProjectRefusal, message: string): ProjectResult {
  return { ok: false, reason, message };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** UTF-8 byte length of a string, computed by hand (no TextEncoder). */
export function utf8Length(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i += 1;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

function bad(what: string): ProjectResult {
  return refuse("field-out-of-range", `That project file has a problem with ${what}.`);
}

const MAX_FILL_SEED = 4294967295;
const MAX_MUTABLE_PARTS = 4;

/**
 * Check a Section's `overrides`. Returns null when refused (wrong type or range, duplicate part,
 * unknown key). Otherwise returns the normalised overrides, or undefined when nothing is set:
 * an empty object or an empty `mutedParts` is accepted and dropped, matching setSectionOverrides.
 * `mutedParts` is sorted ascending.
 */
function parseOverrides(raw: unknown): SectionOverrides | undefined | null {
  if (!isRecord(raw)) return null;
  for (const k of Object.keys(raw)) {
    if (k !== "drumsOff" && k !== "mutedParts" && k !== "fill") return null;
  }
  const out: { drumsOff?: true; mutedParts?: number[]; fill?: number } = {};
  const drumsOff = raw["drumsOff"];
  if (drumsOff !== undefined) {
    if (drumsOff !== true) return null;
    out.drumsOff = true;
  }
  const muted = raw["mutedParts"];
  if (muted !== undefined) {
    if (!Array.isArray(muted)) return null;
    const seen = new Set<number>();
    for (const p of muted as unknown[]) {
      if (typeof p !== "number" || !Number.isInteger(p) || p < 0 || p >= MAX_MUTABLE_PARTS || seen.has(p)) {
        return null;
      }
      seen.add(p);
    }
    if (seen.size > 0) out.mutedParts = [...seen].sort((a, b) => a - b);
  }
  const fill = raw["fill"];
  if (fill !== undefined) {
    if (typeof fill !== "number" || !Number.isInteger(fill) || fill < 0 || fill > MAX_FILL_SEED) return null;
    out.fill = fill;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/** Check an unknown value as a Project. Returns a clean copy. Never throws. */
export function validateProject(value: unknown, expectedRecordId?: string): ProjectResult {
  try {
    if (!isRecord(value)) return refuse("not-object", "That file is not a Gramophantom project.");
    if (value["format"] !== PROJECT_FORMAT) {
      return refuse("bad-format", "That file is not a Gramophantom project.");
    }
    if (value["schemaVersion"] !== PROJECT_SCHEMA_VERSION) {
      return refuse("bad-schema-version", "That project was saved by a version this table does not understand.");
    }
    const recordId = value["recordId"];
    if (typeof recordId !== "string" || recordId.length === 0) return bad("the record id");
    if (expectedRecordId !== undefined && recordId !== expectedRecordId) {
      return refuse(
        "record-id-mismatch",
        `That project was saved for a different record (${recordId} ≠ ${expectedRecordId}).`,
      );
    }
    const tempo = value["tempo"];
    if (typeof tempo !== "number" || !Number.isInteger(tempo) || tempo < MIN_TEMPO || tempo > MAX_TEMPO) {
      return bad("the tempo");
    }

    // Embedded patches.
    const rawPatches = value["patches"];
    if (!Array.isArray(rawPatches)) return bad("the patches");
    const patches: EmbeddedPatch[] = [];
    const ids = new Set<string>();
    for (const e of rawPatches as unknown[]) {
      if (!isRecord(e)) return bad("a patch");
      const id = e["id"];
      if (typeof id !== "string" || id.length === 0 || id.length > MAX_PATCH_ID || ids.has(id)) {
        return bad("a patch id");
      }
      const r = validatePatch(e["patch"]);
      if (!r.ok) return bad("a patch");
      ids.add(id);
      patches.push({ id, patch: r.patch });
    }

    // Scenes.
    const rawScenes = value["scenes"];
    if (!Array.isArray(rawScenes) || rawScenes.length !== SCENE_SLOTS) return bad("the scenes");
    const scenes: (Scene | null)[] = [];
    for (const s of rawScenes as unknown[]) {
      if (s === null) {
        scenes.push(null);
        continue;
      }
      const sc = validateScene(s);
      if (sc === null) return bad("a scene");
      scenes.push(sc);
    }
    const known = new Set<string>([...FACTORY_PRESETS.map((f) => f.id), ...ids]);
    for (const sc of scenes) {
      if (sc !== null && sc.parts.some((p) => !known.has(p.patchId))) {
        return bad("a synth part whose patch is missing");
      }
    }

    // Song.
    const rawSong = value["song"];
    if (!Array.isArray(rawSong) || rawSong.length > MAX_SECTIONS) return bad("the song");
    const song: { sceneIndex: number; bars: number; overrides?: SectionOverrides }[] = [];
    let total = 0;
    for (const s of rawSong as unknown[]) {
      if (!isRecord(s)) return bad("a song section");
      const sceneIndex = s["sceneIndex"];
      const bars = s["bars"];
      if (
        typeof sceneIndex !== "number" ||
        !Number.isInteger(sceneIndex) ||
        sceneIndex < 0 ||
        sceneIndex >= SCENE_SLOTS ||
        typeof bars !== "number" ||
        !isValidSectionLength(bars)
      ) {
        return bad("a song section");
      }
      total += bars;
      if (s["overrides"] === undefined) {
        song.push({ sceneIndex, bars });
        continue;
      }
      const ov = parseOverrides(s["overrides"]);
      if (ov === null) return bad("a song section's overrides");
      if (ov === undefined) song.push({ sceneIndex, bars });
      else song.push({ sceneIndex, bars, overrides: ov });
    }
    if (total > MAX_TOTAL_BARS) return bad("the song length");

    return {
      ok: true,
      project: {
        format: PROJECT_FORMAT,
        schemaVersion: PROJECT_SCHEMA_VERSION,
        recordId,
        tempo,
        scenes,
        song,
        patches,
      },
    };
  } catch {
    return refuse("not-object", "That file is not a Gramophantom project.");
  }
}

/** Parse project text: size check first, then JSON, then validation. Never throws. */
export function parseProjectText(text: string, expectedRecordId?: string): ProjectResult {
  try {
    if (utf8Length(text) > MAX_PROJECT_BYTES) {
      return refuse("too-large", "That project file is larger than 1 MB, so it was not opened.");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return refuse("not-json", "That file is not readable as a project.");
    }
    return validateProject(parsed, expectedRecordId);
  } catch {
    return refuse("not-json", "That file is not readable as a project.");
  }
}

export function serializeProject(project: ProjectFile): string {
  // `overrides` is written only on Sections that have it (undefined is omitted by JSON.stringify).
  const song = project.song.map((s) =>
    s.overrides === undefined ? { sceneIndex: s.sceneIndex, bars: s.bars } : s,
  );
  return JSON.stringify({ ...project, song });
}

/** The embedded patches as an id → Patch map, for patchLibrary.resolvePatch. */
export function embeddedMap(project: ProjectFile): Record<string, Patch> {
  const out: Record<string, Patch> = {};
  for (const e of project.patches) out[e.id] = e.patch;
  return out;
}
