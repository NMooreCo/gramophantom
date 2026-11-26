// The saved Project file: validation, parsing and serialising (Requirements 12.6, 12.8, 12.10, 12.13, 12.14).
// Pure: no I/O, no clock, no DOM. Every validator returns a result and never throws.
//
// Embedded patches: `patches: { id: string; patch: Patch }[]`. Ids are unique. Every part's patchId
// must be a factory preset id or an embedded id; otherwise the Project is refused as "field-out-of-range".

import { FACTORY_PRESETS } from "./factoryPresets.js";
import { validatePatch } from "./patchSchema.js";
import type { Patch } from "./patchSchema.js";
import { SCENE_SLOTS, validateScene, validateSceneV1 } from "./sceneModel.js";
import type { Scene, SceneV1 } from "./sceneModel.js";
import { MAX_SECTIONS, MAX_TOTAL_BARS, TRANSITION_KINDS, isValidSectionLength } from "./songTimeline.js";
import type { Section, SectionOverrides, Song, TransitionKind } from "./songTimeline.js";
import { MAX_BANKS, validatePadBank } from "./padBank.js";
import type { PadBank } from "./padBank.js";
import { isChord } from "./chords.js";
import type { Chord } from "./chords.js";
import { migrateProject } from "./projectMigrate.js";
import { guestRefsResolve, usedGuestIds, validateGuests } from "./guestEntry.js";
import type { GuestEntry } from "./guestEntry.js";
import { DEFAULT_MIX } from "./deskModel.js";
import type { DeskMix } from "./deskModel.js";
import { mixToStored, validateMix } from "./mixSchema.js";
import { DEFAULT_ENDS, validateEnding, validateIntro } from "./songEnds.js";
import type { Ending, Intro } from "./songEnds.js";

export const PROJECT_FORMAT = "gramophantom-project";
export const PROJECT_SCHEMA_VERSION = 5;
export const MAX_TRACK_MUTES = 128;
export const MAX_PROJECT_BYTES = 1024 * 1024;
export const MIN_TEMPO = 60;
export const MAX_TEMPO = 180;
export const MAX_PATCH_ID = 64;

export interface EmbeddedPatch {
  id: string;
  patch: Patch;
}

/** A schema version 2 Project (the-program): banks, no guests. */
export interface ProjectFileV2 {
  format: typeof PROJECT_FORMAT;
  schemaVersion: 2;
  recordId: string;
  tempo: number;
  /** 1..26 Pad_Banks, unique ids (the-program R5.5). */
  banks: PadBank[];
  scenes: (Scene | null)[]; // exactly 8
  song: Song;
  patches: EmbeddedPatch[];
}

/** A schema version 3 Project (guest-spirits): version 2 plus the records its Pads borrow from. */
export interface ProjectFileV3 extends Omit<ProjectFileV2, "schemaVersion"> {
  schemaVersion: 3;
  /** 0..8 Guest_Entries, each used by at least one Pad, in order of first use. */
  guests: GuestEntry[];
}

/** A schema version 4 Project (mixing-desk): version 3 plus the Mix of the song. */
export type ProjectFileV4 = Omit<ProjectFileV3, "schemaVersion"> & {
  schemaVersion: 4;
  mix: DeskMix;
};

/** The current Project (version 5, song-endings): version 4 plus the Intro and the Ending of the song. */
export type ProjectFile = Omit<ProjectFileV4, "schemaVersion"> & {
  schemaVersion: 5;
  intro: Intro;
  ending: Ending;
};

/** A schema version 1 Project (song-builder): no banks, cells hold pad numbers 1..8. */
export interface ProjectFileV1 {
  format: typeof PROJECT_FORMAT;
  schemaVersion: 1;
  recordId: string;
  tempo: number;
  scenes: (SceneV1 | null)[];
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
const OVERRIDE_KEYS_V1 = ["drumsOff", "mutedParts", "fill"];
const OVERRIDE_KEYS_V2 = [...OVERRIDE_KEYS_V1, "trackMutes", "transition"];
const TRACK_MUTE = /^(?:original|lane:[a-z0-9-]{1,64}|bank:b[0-9]{1,6})$/;

/** Track_Ids a Section may store in `trackMutes`: lanes, the original and banks (drums and parts keep their own fields). */
export function isStorableTrackMute(id: string): boolean {
  return TRACK_MUTE.test(id);
}

function parseOverrides(raw: unknown, version: 1 | 2, bankIds: ReadonlySet<string>): SectionOverrides | undefined | null {
  if (!isRecord(raw)) return null;
  const keys = version === 1 ? OVERRIDE_KEYS_V1 : OVERRIDE_KEYS_V2;
  for (const k of Object.keys(raw)) {
    if (!keys.includes(k)) return null;
  }
  const out: { drumsOff?: true; mutedParts?: number[]; fill?: number; trackMutes?: string[]; transition?: TransitionKind } = {};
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
  const tm = raw["trackMutes"];
  if (tm !== undefined) {
    if (!Array.isArray(tm) || tm.length > MAX_TRACK_MUTES) return null;
    const seen = new Set<string>();
    for (const id of tm as unknown[]) {
      if (typeof id !== "string" || !isStorableTrackMute(id) || seen.has(id)) return null;
      seen.add(id);
    }
    // A Track_Id naming a bank that is not in the Project is dropped, not refused.
    const kept = [...seen].filter((id) => !id.startsWith("bank:") || bankIds.has(id.slice(5))).sort();
    if (kept.length > 0) out.trackMutes = kept;
  }
  const tr = raw["transition"];
  if (tr !== undefined) {
    if (typeof tr !== "string" || !(TRANSITION_KINDS as readonly string[]).includes(tr)) return null;
    if (out.fill !== undefined) return null;
    out.transition = tr as TransitionKind;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

function parseChords(raw: unknown, bars: number): Chord[] | null {
  if (!Array.isArray(raw) || raw.length !== bars) return null;
  const out: Chord[] = [];
  for (const c of raw as unknown[]) {
    if (!isChord(c)) return null;
    out.push(c);
  }
  return out;
}

type SceneCheck<S> = (v: unknown) => S | null;

interface Common<S> {
  recordId: string;
  tempo: number;
  scenes: (S | null)[];
  song: Section[];
  patches: EmbeddedPatch[];
}

/** The checks both versions share. Returns a refusal or the clean common fields. */
function validateCommon<S extends { parts: readonly { patchId: string }[] }>(
  value: Record<string, unknown>,
  expectedRecordId: string | undefined,
  checkScene: SceneCheck<S>,
  version: 1 | 2,
  bankIds: ReadonlySet<string>,
): ProjectResult | Common<S> {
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
  const scenes: (S | null)[] = [];
  for (const s of rawScenes as unknown[]) {
    if (s === null) {
      scenes.push(null);
      continue;
    }
    const sc = checkScene(s);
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
  const song: Section[] = [];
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
    let section: { sceneIndex: number; bars: number; chords?: Chord[]; overrides?: SectionOverrides } = { sceneIndex, bars };
    if (s["chords"] !== undefined) {
      if (version === 1) return bad("a song section");
      const chords = parseChords(s["chords"], bars);
      if (chords === null) return bad("a song section's chords");
      section = { ...section, chords };
    }
    if (s["overrides"] !== undefined) {
      const ov = parseOverrides(s["overrides"], version, bankIds);
      if (ov === null) return bad("a song section's overrides");
      if (ov !== undefined) section = { ...section, overrides: ov };
    }
    song.push(section);
  }
  if (total > MAX_TOTAL_BARS) return bad("the song length");
  return { recordId, tempo, scenes, song, patches };
}

function isRefusal<S>(r: ProjectResult | Common<S>): r is ProjectResult {
  return "ok" in r;
}

/** Check an unknown value as a schema version 1 Project (song-builder). Never throws. */
export function validateProjectV1(
  value: unknown,
  expectedRecordId?: string,
): { ok: true; project: ProjectFileV1 } | { ok: false; reason: ProjectRefusal; message: string } {
  try {
    if (!isRecord(value)) return { ok: false, reason: "not-object", message: "That file is not a Gramophantom project." };
    if (value["format"] !== PROJECT_FORMAT) {
      return { ok: false, reason: "bad-format", message: "That file is not a Gramophantom project." };
    }
    if (value["schemaVersion"] !== 1) {
      return { ok: false, reason: "bad-schema-version", message: "That project was saved by a version this table does not understand." };
    }
    const c = validateCommon(value, expectedRecordId, validateSceneV1, 1, new Set());
    if (isRefusal(c)) return c as { ok: false; reason: ProjectRefusal; message: string };
    return { ok: true, project: { format: PROJECT_FORMAT, schemaVersion: 1, ...c } };
  } catch {
    return { ok: false, reason: "not-object", message: "That file is not a Gramophantom project." };
  }
}

function validateBanks(raw: unknown): PadBank[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_BANKS) return null;
  const out: PadBank[] = [];
  const ids = new Set<string>();
  for (const b of raw as unknown[]) {
    const vb = validatePadBank(b);
    if (vb === null || ids.has(vb.id)) return null;
    ids.add(vb.id);
    out.push(vb);
  }
  return out;
}

/**
 * Check an unknown value as a Project. Version 1 is validated with the song-builder rules and
 * migrated in memory (the-program R6.1), so the result is always version 2. Returns a clean copy.
 * Never throws.
 */
export function validateProject(value: unknown, expectedRecordId?: string): ProjectResult {
  try {
    if (!isRecord(value)) return refuse("not-object", "That file is not a Gramophantom project.");
    if (value["format"] !== PROJECT_FORMAT) {
      return refuse("bad-format", "That file is not a Gramophantom project.");
    }
    const version = value["schemaVersion"];
    if (version === 1) {
      const v1 = validateProjectV1(value, expectedRecordId);
      if (!v1.ok) return v1;
      return { ok: true, project: migrateProject(v1.project) };
    }
    if (version !== 2 && version !== 3 && version !== 4 && version !== 5) {
      if (typeof version === "number" && (!Number.isInteger(version) || version > PROJECT_SCHEMA_VERSION)) {
        return refuse(
          "bad-schema-version",
          `That project was saved by version ${String(version)}, which this table does not understand.`,
        );
      }
      return refuse("bad-schema-version", "That project was saved by a version this table does not understand.");
    }
    const banks = validateBanks(value["banks"]);
    if (banks === null) return bad("the pad banks");
    let guests: GuestEntry[] = [];
    if (version === 3 || version === 4 || version === 5) {
      const hostId = value["recordId"];
      const g = validateGuests(value["guests"], typeof hostId === "string" ? hostId : undefined);
      if (g === null) return bad("the guest records");
      guests = g;
    }
    if (!guestRefsResolve(banks, guests)) return bad("a pad slice's borrowed record");
    const bankIds = new Set(banks.map((b) => b.id));
    const c = validateCommon(value, expectedRecordId, validateScene, 2, bankIds);
    if (isRefusal(c)) return c;
    for (const sc of c.scenes) {
      if (sc === null) continue;
      if (sc.padSteps.some((cell) => cell !== null && !bankIds.has(cell.bank))) {
        return bad("a pad step whose bank is missing");
      }
    }
    let mix: DeskMix = DEFAULT_MIX;
    if (version === 4 || version === 5) {
      const m = validateMix(value["mix"], { bankIds, guestIds: new Set(guests.map((g) => g.id)) });
      if (!m.ok) return { ok: false, reason: m.reason, message: m.message };
      mix = m.mix;
    }
    let intro: Intro = DEFAULT_ENDS.intro;
    let ending: Ending = DEFAULT_ENDS.ending;
    if (version === 5) {
      const i = validateIntro(value["intro"]);
      if (i === null) return bad("the intro");
      const e = validateEnding(value["ending"]);
      if (e === null) return bad("the ending");
      intro = i;
      ending = e;
    }
    return {
      ok: true,
      project: {
        format: PROJECT_FORMAT,
        schemaVersion: PROJECT_SCHEMA_VERSION,
        recordId: c.recordId,
        tempo: c.tempo,
        banks,
        scenes: c.scenes,
        song: c.song,
        patches: c.patches,
        guests,
        mix,
        intro,
        ending,
      },
    };
  } catch {
    return refuse("not-object", "That file is not a Gramophantom project.");
  }
}

/** Empties every Pad_Step_Row cell whose bank is not in the Project, so a save always validates. */
export function dropDanglingRefs(project: ProjectFile): ProjectFile {
  const ids = new Set(project.banks.map((b) => b.id));
  let changed = false;
  const scenes = project.scenes.map((s) => {
    if (s === null || s.padSteps.every((c) => c === null || ids.has(c.bank))) return s;
    changed = true;
    return { ...s, padSteps: s.padSteps.map((c) => (c !== null && !ids.has(c.bank) ? null : c)) };
  });
  let song = project.song;
  if (project.song.some((sec) => sec.overrides?.trackMutes?.some((id) => id.startsWith("bank:") && !ids.has(id.slice(5))))) {
    changed = true;
    song = project.song.map((sec) => {
      const tm = sec.overrides?.trackMutes;
      if (tm === undefined) return sec;
      const kept = tm.filter((id) => !id.startsWith("bank:") || ids.has(id.slice(5)));
      const { trackMutes: _old, ...rest } = sec.overrides as SectionOverrides;
      const overrides: SectionOverrides = kept.length > 0 ? { ...rest, trackMutes: kept } : rest;
      const { overrides: _o, ...base } = sec;
      return Object.keys(overrides).length === 0 ? base : { ...base, overrides };
    });
  }
  const guestIds = new Set(usedGuestIds(project.banks).filter((id) => project.guests.some((g) => g.id === id)));
  const keepStrip = (id: string): boolean =>
    (!id.startsWith("bank:") || ids.has(id.slice(5))) && (!id.startsWith("guest:") || guestIds.has(id.slice(6)));
  let mix = project.mix;
  if (mix.strips.some((s) => !keepStrip(s.id))) {
    changed = true;
    mix = { ...mix, strips: mix.strips.filter((s) => keepStrip(s.id)) };
  }
  return changed ? { ...project, scenes, song, mix } : project;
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
  const song = project.song.map((s) => {
    const out: Record<string, unknown> = { sceneIndex: s.sceneIndex, bars: s.bars };
    if (s.chords !== undefined) out["chords"] = s.chords;
    if (s.overrides !== undefined) out["overrides"] = s.overrides;
    return out;
  });
  // A Guest_Entry is written only when a Pad uses it, in order of first use.
  const order = usedGuestIds(project.banks);
  const guests = order.map((id) => project.guests.find((g) => g.id === id)).filter((g): g is GuestEntry => g !== undefined);
  // The key order is fixed here, so the text never depends on the order of the keys of the input.
  return JSON.stringify({
    format: project.format,
    schemaVersion: project.schemaVersion,
    recordId: project.recordId,
    tempo: project.tempo,
    banks: project.banks,
    scenes: project.scenes,
    song,
    patches: project.patches,
    guests,
    mix: mixToStored(project.mix),
    intro: project.intro,
    ending: project.ending,
  });
}

/** The embedded patches as an id → Patch map, for patchLibrary.resolvePatch. */
export function embeddedMap(project: ProjectFile): Record<string, Patch> {
  const out: Record<string, Patch> = {};
  for (const e of project.patches) out[e.id] = e.patch;
  return out;
}
