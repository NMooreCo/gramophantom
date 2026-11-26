// the-program R6.12 and R5.9: the song-builder (version 1) starter loads, migrates and schedules the
// same events; the largest valid Project serialises under 1 MB.
import { MAX_MIX_STRIPS, PAN_MIN, SEND_MAX } from "../../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId } from "../../../src/app/audio/deskModel.js";
import { MAX_GUESTS, MAX_GUEST_ID, MAX_GUEST_STEMS, MAX_GUEST_TEXT } from "../../../src/app/audio/guestEntry.js";
import type { GuestEntry } from "../../../src/app/audio/guestEntry.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { scheduleSong } from "../../../src/app/audio/bounceSchedule.js";
import type { BounceSchedule } from "../../../src/app/audio/bounceSchedule.js";
import { MIGRATED_FIRST_PAD, migrateProject, migrateV4 } from "../../../src/app/audio/projectMigrate.js";
import { DEFAULT_ENDS } from "../../../src/app/audio/songEnds.js";
import {
  MAX_PROJECT_BYTES,
  PROJECT_FORMAT,
  PROJECT_SCHEMA_VERSION,
  parseProjectText,
  serializeProject,
  utf8Length,
  validateProject,
} from "../../../src/app/audio/projectSchema.js";
import type { ProjectFile, ProjectFileV4 } from "../../../src/app/audio/projectSchema.js";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { DEFAULT_PAD_SETTINGS, MAX_BANKS } from "../../../src/app/audio/padBank.js";
import type { PadBank } from "../../../src/app/audio/padBank.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import { createStore } from "../../../src/app/lib/store.js";

const dir = resolve(__dirname, "../fixtures");
const read = (name: string): string => readFileSync(resolve(dir, name), "utf8");

describe("version 1 fixtures (song-builder starter)", () => {
  const fileText = read("v1-starter-file.json");
  const v1Schedule = JSON.parse(read("v1-starter-schedule.json")) as BounceSchedule;

  it("the file and the stored Project both load as the current version", () => {
    const r = parseProjectText(fileText, "fixture-record");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(r.project.intro).toEqual(DEFAULT_ENDS.intro);
    expect(r.project.ending).toEqual(DEFAULT_ENDS.ending);
    expect(r.project.banks.length).toBe(1);
    const projectObj = JSON.parse(read("v1-starter-project.json")) as unknown;
    const r2 = validateProject(projectObj, "fixture-record");
    expect(r2).toEqual(r);
  });

  it("schedules the same events: pad n of the phrase becomes pad 8 + n of bank b1", () => {
    const r = parseProjectText(fileText, "fixture-record");
    if (!r.ok) throw new Error(r.message);
    const p = r.project;
    const now = scheduleSong(p.song, p.scenes, p.tempo, { banks: p.banks });
    const mapped = v1Schedule.events.map((e) =>
      e.kind === "pad" ? { ...e, bankId: "b1", padIndex: MIGRATED_FIRST_PAD + e.padIndex } : e,
    );
    expect(now.events).toEqual(mapped);
    expect(now.sections).toEqual(v1Schedule.sections);
    expect(now.totalSeconds).toBeCloseTo(v1Schedule.totalSeconds, 9);
  });

  it("the Store loads a stored version 1 Project and saves the current version", () => {
    const mem = new Map<string, string>([["gramophantom.project.fixture-record", fileText]]);
    const store = createStore({
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => void mem.set(k, v),
      removeItem: (k) => void mem.delete(k),
    });
    const loaded = store.loadProject("fixture-record");
    expect(loaded.setAside).toBe(false);
    expect(loaded.project?.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    if (loaded.project === null) return;
    expect(store.saveProject("fixture-record", loaded.project)).toBe("ok");
    expect(JSON.parse(mem.get("gramophantom.project.fixture-record") ?? "{}").schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
  });

  it("a stored Project that cannot be read is set aside", () => {
    const mem = new Map<string, string>([["gramophantom.project.r", JSON.stringify({ format: PROJECT_FORMAT, schemaVersion: 1, scenes: 3 })]]);
    const store = createStore({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) });
    expect(store.loadProject("r")).toEqual({ project: null, setAside: true });
    expect(mem.has("gramophantom.setaside.r")).toBe(true);
  });
});

describe("the largest valid Project", () => {
  it("serialises to under 1 MB and validates", () => {
    // 8 Guest_Entries with the longest ids (100 characters), text (120) and 12 stems each. Every Pad borrows from one.
    const guests: GuestEntry[] = Array.from({ length: MAX_GUESTS }, (_, g) => ({
      id: `g${g}${"a".repeat(MAX_GUEST_ID - 2)}`,
      title: "t".repeat(MAX_GUEST_TEXT),
      artist: "a".repeat(MAX_GUEST_TEXT),
      stems: ["voice", "band", ...Array.from({ length: MAX_GUEST_STEMS - 2 }, (_, k) => `instrument-${String(k).padStart(2, "0")}${"x".repeat(51)}`)],
    }));
    const pad = (i: number, b: number) => ({
      slice: { lane: "instrument-bass-saxophone", start: 1234.567891 + i, end: 1235.987654 + i, record: guests[(b * 16 + i) % MAX_GUESTS]!.id },
      settings: { ...DEFAULT_PAD_SETTINGS, gainDb: -12.345678, attackMs: 123.456789, releaseMs: 987.654321, cutoffHz: 12345.6789, warblePct: 33.333333, mode: "loop" as const, choke: 4 as const },
      label: "x".repeat(24),
    });
    const banks: PadBank[] = Array.from({ length: MAX_BANKS }, (_, b) => ({
      id: `b${b + 1}`,
      name: "n".repeat(24),
      pads: Array.from({ length: 16 }, (_, i) => pad(i, b)),
    }));
    // The maximal Mix: 26 banks + 8 guests + original + drums + 4 parts + 24 lanes = 64 strips, none at a default value.
    const LONG_DB = -59.99999999999999;
    const stripIds: MixTrackId[] = [
      ...banks.map((b) => `bank:${b.id}` as const),
      ...guests.map((g) => `guest:${g.id}` as const),
      "original",
      "drums",
      ...[0, 1, 2, 3].map((n) => `part:${n}` as const),
      ...Array.from({ length: MAX_MIX_STRIPS - 40 }, (_, i) => `lane:instrument-${String(i).padStart(2, "0")}${"y".repeat(51)}` as const),
    ];
    const mix: DeskMix = {
      strips: stripIds.map((id) => ({ id, level: LONG_DB, pan: PAN_MIN, send: SEND_MAX, mute: true, solo: true })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      master: LONG_DB,
      room: "picture-palace",
    };
    const patchId = FACTORY_PRESETS[0]!.id;
    const notes = Array.from({ length: 64 }, (_, step) => ({ pitch: 100, step, length: 1, velocity: 127 }));
    const scene = {
      ...emptyScene("s".repeat(24)),
      padSteps: Array.from({ length: 16 }, (_, i) => ({ bank: `b${26 - (i % 10)}`, pad: 15 })),
      parts: Array.from({ length: 4 }, () => ({ patchId, volume: 100, mute: false, snapMode: "chromatic" as const, bars: 4 as const, notes, followChords: true })),
    };
    const trackMutes = [...banks.map((b) => `bank:${b.id}`), "original", ...Array.from({ length: 101 }, (_, i) => `lane:instrument-${String(i).padStart(10, "0")}`)].sort();
    const song = Array.from({ length: 64 }, (_, i) => ({
      sceneIndex: i % 8,
      bars: 4,
      chords: ["1", "4", "V7", "6"] as const,
      overrides: i % 2 === 0 ? { mutedParts: [0, 1, 2, 3], trackMutes, transition: "tape-stop" as const } : { drumsOff: true as const, mutedParts: [0, 1, 2, 3], fill: 4294967295, trackMutes },
    }));
    const p: ProjectFile = {
      format: PROJECT_FORMAT,
      schemaVersion: 5,
      recordId: "columbia-14093-d-down-home-blues",
      tempo: 180,
      banks,
      scenes: Array.from({ length: 8 }, () => scene),
      song: song.map((s) => ({ ...s, chords: [...s.chords] })),
      patches: [],
      guests,
      mix,
      // The longest Intro and Ending (song-endings R12.9): the size bound holds with the largest Ends.
      intro: { kind: "count-in", bars: 2, sound: "woodblock" },
      ending: { kind: "hold-ritardando", beats: 4, end: "cymbal", bars: 4, endPercent: 95 },
    };
    const text = serializeProject(p);
    expect(validateProject(JSON.parse(text)).ok).toBe(true);
    expect(utf8Length(text)).toBeLessThan(MAX_PROJECT_BYTES);
    const parsed = parseProjectText(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.project.mix.strips.length).toBe(MAX_MIX_STRIPS);
    expect(parsed.project.mix.room).toBe("picture-palace");
    expect(serializeProject(parsed.project)).toBe(text);
  });
});

describe("version 4 to version 5 (song-endings R12.3)", () => {
  const v4: ProjectFileV4 = {
    format: PROJECT_FORMAT,
    schemaVersion: 4,
    recordId: "rec-v4",
    tempo: 96,
    banks: [{ id: "b1", name: "Bank A", pads: Array.from({ length: 16 }, () => null) }],
    scenes: [emptyScene("Verse"), null, null, null, null, null, null, null],
    song: [{ sceneIndex: 0, bars: 4 }],
    patches: [],
    guests: [],
    mix: { strips: [], master: -3, room: "parlour" },
  };

  it("adds Default_Ends and changes no other field", () => {
    const out = migrateProject(v4);
    expect(out.schemaVersion).toBe(5);
    expect(out.intro).toEqual(DEFAULT_ENDS.intro);
    expect(out.ending).toEqual(DEFAULT_ENDS.ending);
    const { schemaVersion: _a, ...before } = v4;
    const { schemaVersion: _b, intro: _i, ending: _e, ...after } = out;
    expect(after).toEqual(before);
    expect(migrateV4(v4)).toEqual(out);
  });

  it("a stored version 4 file text loads as version 5 with Default_Ends", () => {
    const r = validateProject(JSON.parse(JSON.stringify(v4)), "rec-v4");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project).toEqual(migrateV4(v4));
  });
});