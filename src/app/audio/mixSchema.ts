// The Mix in the Project_File (schema version 4): validation and the stored form.
// Pure: no I/O, no clock, no DOM. validateMix never throws.
//
// A Level or Master_Level is stored as a finite dB (-60..6) or the string "-inf".

import { LEVEL_FLOOR, LEVEL_MAX, MAX_MIX_STRIPS, PAN_MAX, PAN_MIN, SEND_MAX, SEND_MIN, isDefaultStrip } from "./deskModel.js";
import type { DeskMix, DeskStrip, DeskStripEntry, MixTrackId, RoomChoice } from "./deskModel.js";
import { GUEST_ID_PATTERN } from "./guestEntry.js";

export { MAX_MIX_STRIPS };

export type StoredLevel = number | "-inf";

export interface StoredStrip {
  id: string;
  level: StoredLevel;
  pan: number;
  send: number;
  mute: boolean;
  solo: boolean;
}

export interface StoredMix {
  strips: StoredStrip[];
  master: StoredLevel;
  room: RoomChoice;
}

/** What the Project holds, so a strip for a Track the Project lacks can be dropped. */
export interface KnownTracks {
  bankIds: ReadonlySet<string>;
  guestIds: ReadonlySet<string>;
}

export type MixResult =
  | { ok: true; mix: DeskMix }
  | { ok: false; reason: "field-out-of-range"; message: string };

const ROOMS: readonly string[] = ["off", "parlour", "dance-hall", "picture-palace"];
const LANE_ID = /^lane:[a-z0-9-]{1,64}$/;
const BANK_ID = /^bank:(b[0-9]{1,6})$/;
const PART_ID = /^part:[0-3]$/;

function refuse(what: string): MixResult {
  return { ok: false, reason: "field-out-of-range", message: `That project file has a problem with ${what}.` };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** True when the id matches one of the Mix_Track_Id forms. */
function wellFormed(id: string): boolean {
  if (id === "original" || id === "drums") return true;
  if (LANE_ID.test(id) || BANK_ID.test(id) || PART_ID.test(id)) return true;
  return id.startsWith("guest:") && GUEST_ID_PATTERN.test(id.slice(6));
}

/** Level: a finite number in -60..6, or "-inf". Null when refused. */
function readLevel(v: unknown): number | null {
  if (v === "-inf") return Number.NEGATIVE_INFINITY;
  if (typeof v !== "number" || !Number.isFinite(v) || v < LEVEL_FLOOR || v > LEVEL_MAX) return null;
  return v === 0 ? 0 : v;
}

function readWhole(v: unknown, min: number, max: number): number | null {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) return null;
  return v === 0 ? 0 : v;
}

/** Check an unknown value as a Mix. Strips for a missing bank or guest and default strips are dropped. Never throws. */
export function validateMix(raw: unknown, known: KnownTracks): MixResult {
  try {
    if (!isRecord(raw)) return refuse("the mix");
    const rawStrips = raw["strips"];
    if (!Array.isArray(rawStrips)) return refuse("the mix");
    if (rawStrips.length > MAX_MIX_STRIPS) return refuse("the mix strips");
    const rawMaster = raw["master"];
    const rawRoom = raw["room"];
    if (typeof rawMaster !== "number" && typeof rawMaster !== "string") return refuse("the mix");
    if (typeof rawRoom !== "string") return refuse("the mix");
    const master = readLevel(rawMaster);
    if (master === null) return refuse("the master level");
    if (!ROOMS.includes(rawRoom)) return refuse("the room choice");

    const seen = new Set<string>();
    const strips: DeskStripEntry[] = [];
    for (const e of rawStrips as unknown[]) {
      if (!isRecord(e)) return refuse("the mix");
      const id = e["id"];
      if (typeof id !== "string" || !wellFormed(id) || seen.has(id)) return refuse("a strip's id");
      seen.add(id);
      const level = readLevel(e["level"]);
      if (level === null) return refuse("a strip's level");
      const pan = readWhole(e["pan"], PAN_MIN, PAN_MAX);
      if (pan === null) return refuse("a strip's pan");
      const send = readWhole(e["send"], SEND_MIN, SEND_MAX);
      if (send === null) return refuse("a strip's room send");
      const mute = e["mute"];
      const solo = e["solo"];
      if (typeof mute !== "boolean" || typeof solo !== "boolean") return refuse("a strip's mute or solo");

      const bank = BANK_ID.exec(id);
      if (bank !== null && !known.bankIds.has(bank[1] as string)) continue;
      if (id.startsWith("guest:") && !known.guestIds.has(id.slice(6))) continue;
      const strip: DeskStrip = { level, pan, send, mute, solo };
      if (isDefaultStrip(strip)) continue;
      strips.push({ id: id as MixTrackId, ...strip });
    }
    strips.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { ok: true, mix: { strips, master, room: rawRoom as RoomChoice } };
  } catch {
    return refuse("the mix");
  }
}

function storedLevel(db: number): StoredLevel {
  if (db === Number.NEGATIVE_INFINITY) return "-inf";
  return db === 0 ? 0 : db;
}

/**
 * The JSON-safe form of a Mix: default strips dropped, sorted by id, fixed key order,
 * minus infinity as "-inf". One Mix always gives one text.
 */
export function mixToStored(mix: DeskMix): StoredMix {
  const strips = mix.strips
    .filter((s) => !isDefaultStrip(s))
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(
      (s): StoredStrip => ({
        id: s.id,
        level: storedLevel(s.level),
        pan: s.pan === 0 ? 0 : s.pan,
        send: s.send === 0 ? 0 : s.send,
        mute: s.mute,
        solo: s.solo,
      }),
    );
  return { strips, master: storedLevel(mix.master), room: mix.room };
}
