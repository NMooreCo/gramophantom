// Pure Song_Shelf model: the Shelf_Index, its validator and serializer, and the shelf
// operations. No I/O, no clock (callers pass the time in milliseconds), no DOM.

import type { Song } from "./songTimeline";

export const SHELF_CAP = 12;
export const SONG_NAME_MAX = 40;
export const SHELF_FORMAT = "gramophantom-shelf";
export const SHELF_SCHEMA_VERSION = 1;

/** Highest Take_Number and Take_Counter value. */
export const TAKE_MAX = 9999;
/** Upper bound for the id counter, so a damaged index cannot hold an absurd value. */
const SEQ_MAX = 1_000_000;
/** Most Bars a Song may hold (MAX_TOTAL_BARS in songTimeline). */
const BARS_MAX = 256;

/** song-timing R2.12: "starter" is a song a starter built, whatever its crate; the others come from a form. */
export type ShelfForm = "blues" | "aaba" | "verse-chorus" | "starter" | null;
/** The form every starter Take is shelved with (song-timing R2.12). */
export const STARTER_FORM = "starter" satisfies ShelfForm;

export interface ShelfRow {
  readonly id: string;
  readonly name: string;
  readonly take: number | null;
  readonly form: ShelfForm;
  readonly bars: number;
  readonly editedAt: number;
}

export interface ShelfIndex {
  readonly format: typeof SHELF_FORMAT;
  readonly schemaVersion: 1;
  readonly recordId: string;
  readonly active: string | null;
  readonly nextTake: number;
  readonly nextSeq: number;
  readonly songs: readonly ShelfRow[];
}

export type ShelfParse =
  | { readonly ok: true; readonly shelf: ShelfIndex }
  | { readonly ok: false; readonly reason: string };

export type NameResult =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false; readonly reason: "empty" | "too-long" };

export type AddResult =
  | { readonly ok: true; readonly shelf: ShelfIndex; readonly id: string }
  | { readonly ok: false; readonly reason: "full" };

export type TakeResult =
  | { readonly ok: true; readonly shelf: ShelfIndex; readonly id: string; readonly take: number }
  | { readonly ok: false; readonly reason: "full" };

export type DuplicateResult =
  | { readonly ok: true; readonly shelf: ShelfIndex; readonly id: string }
  | { readonly ok: false; readonly reason: "full" | "missing" };

export type RenameResult =
  | { readonly ok: true; readonly shelf: ShelfIndex }
  | { readonly ok: false; readonly reason: "empty" | "too-long" | "missing" };

export type RestoreResult =
  | { readonly ok: true; readonly shelf: ShelfIndex }
  | { readonly ok: false; readonly reason: "full" | "id-taken" };

export interface DeleteResult {
  readonly shelf: ShelfIndex;
  readonly removed: ShelfRow;
  readonly index: number;
}

export type HearPlan =
  | { readonly kind: "write-take-1" }
  | { readonly kind: "add-take"; readonly take: number }
  | { readonly kind: "play-active"; readonly reason: "shelf-full" };

const FORMS: readonly string[] = ["blues", "aaba", "verse-chorus", "starter"];
const ID_PATTERN = /^s(\d+)$/;

function nameLength(text: string): number {
  return Array.from(text).length;
}

function cutName(text: string): string {
  return Array.from(text).slice(0, SONG_NAME_MAX).join("").trim();
}

function isInt(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function seqOf(id: string): number | null {
  const m = ID_PATTERN.exec(id);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) ? n : null;
}

export function emptyShelf(recordId: string): ShelfIndex {
  return {
    format: SHELF_FORMAT,
    schemaVersion: SHELF_SCHEMA_VERSION,
    recordId,
    active: null,
    nextTake: 1,
    nextSeq: 1,
    songs: [],
  };
}

function parseRow(raw: unknown, nextSeq: number): ShelfRow | string {
  if (!isRecord(raw)) return "a song row is not an object";
  const { id, name, take, form, bars, editedAt } = raw;
  if (typeof id !== "string") return "a song id is not text";
  const seq = seqOf(id);
  if (seq === null || seq < 1 || seq >= nextSeq) return "a song id is out of range";
  if (typeof name !== "string" || name.trim() !== name) return "a song name is not trimmed text";
  const len = nameLength(name);
  if (len < 1 || len > SONG_NAME_MAX) return "a song name is out of range";
  if (take !== null && !isInt(take, 1, TAKE_MAX)) return "a take number is out of range";
  if (form !== null && !(typeof form === "string" && FORMS.includes(form))) return "a song form is unknown";
  if (!isInt(bars, 0, BARS_MAX)) return "a bar count is out of range";
  if (!isInt(editedAt, 0, Number.MAX_SAFE_INTEGER)) return "an edited time is out of range";
  return { id, name, take, form: form as ShelfForm, bars, editedAt };
}

/** Never throws. Refuses a wrong format, version, record, duplicate ids, a missing active song and bad counters. */
export function parseShelfText(text: string, recordId: string): ShelfParse {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: "not JSON" };
  }
  if (!isRecord(value)) return { ok: false, reason: "not an object" };
  if (value.format !== SHELF_FORMAT) return { ok: false, reason: "wrong format" };
  if (value.schemaVersion !== SHELF_SCHEMA_VERSION) return { ok: false, reason: "wrong version" };
  if (value.recordId !== recordId) return { ok: false, reason: "wrong record" };
  const { active, nextTake, nextSeq, songs } = value;
  if (!isInt(nextTake, 1, TAKE_MAX)) return { ok: false, reason: "take counter out of range" };
  if (!isInt(nextSeq, 1, SEQ_MAX)) return { ok: false, reason: "id counter out of range" };
  if (!Array.isArray(songs)) return { ok: false, reason: "songs is not a list" };
  if (songs.length > SHELF_CAP) return { ok: false, reason: "too many songs" };
  const rows: ShelfRow[] = [];
  const seen = new Set<string>();
  for (const raw of songs as unknown[]) {
    const row = parseRow(raw, nextSeq);
    if (typeof row === "string") return { ok: false, reason: row };
    if (seen.has(row.id)) return { ok: false, reason: "duplicate song id" };
    seen.add(row.id);
    rows.push(row);
  }
  if (active !== null && (typeof active !== "string" || !seen.has(active))) {
    return { ok: false, reason: "active song is not listed" };
  }
  if (active === null && rows.length > 0) return { ok: false, reason: "no active song" };
  return {
    ok: true,
    shelf: {
      format: SHELF_FORMAT,
      schemaVersion: SHELF_SCHEMA_VERSION,
      recordId,
      active,
      nextTake,
      nextSeq,
      songs: rows,
    },
  };
}

/** Fixed key order, so parse then serialize is stable. */
export function serializeShelf(s: ShelfIndex): string {
  return JSON.stringify({
    format: s.format,
    schemaVersion: s.schemaVersion,
    recordId: s.recordId,
    active: s.active,
    nextTake: s.nextTake,
    nextSeq: s.nextSeq,
    songs: s.songs.map((r) => ({
      id: r.id,
      name: r.name,
      take: r.take,
      form: r.form,
      bars: r.bars,
      editedAt: r.editedAt,
    })),
  });
}

export function barsOf(song: Song): number {
  let total = 0;
  for (const section of song) total += section.bars;
  return total;
}

export function cleanSongName(raw: string): NameResult {
  const name = raw.trim();
  if (name.length === 0) return { ok: false, reason: "empty" };
  if (nameLength(name) > SONG_NAME_MAX) return { ok: false, reason: "too-long" };
  return { ok: true, name };
}

function clampBars(bars: number): number {
  if (!Number.isFinite(bars)) return 0;
  return Math.min(BARS_MAX, Math.max(0, Math.trunc(bars)));
}

function clampTime(at: number): number {
  if (!Number.isFinite(at)) return 0;
  return Math.max(0, Math.trunc(at));
}

function isFull(s: ShelfIndex): boolean {
  return s.songs.length >= SHELF_CAP;
}

export function addSong(s: ShelfIndex, row: Omit<ShelfRow, "id">): AddResult {
  if (isFull(s)) return { ok: false, reason: "full" };
  const id = `s${s.nextSeq}`;
  const cleaned = cleanSongName(cutName(row.name));
  const name = cleaned.ok ? cleaned.name : `Song ${s.nextSeq}`;
  const added: ShelfRow = {
    id,
    name,
    take: row.take,
    form: row.form,
    bars: clampBars(row.bars),
    editedAt: clampTime(row.editedAt),
  };
  return {
    ok: true,
    id,
    shelf: { ...s, active: id, nextSeq: s.nextSeq + 1, songs: [...s.songs, added] },
  };
}

/** Adds "Take <nextTake>" at the end and raises the Take_Counter (clamped to 9999). */
export function addTake(s: ShelfIndex, form: ShelfForm, bars: number, at: number): TakeResult {
  const take = s.nextTake;
  const added = addSong(s, { name: `Take ${take}`, take, form, bars, editedAt: at });
  if (!added.ok) return added;
  return {
    ok: true,
    id: added.id,
    take,
    shelf: { ...added.shelf, nextTake: Math.min(TAKE_MAX, take + 1) },
  };
}

/** Inserts a copy directly after the original and makes it the Active_Song. */
export function duplicateSong(s: ShelfIndex, id: string, at: number): DuplicateResult {
  const at0 = s.songs.findIndex((r) => r.id === id);
  const source = s.songs[at0];
  if (at0 < 0 || source === undefined) return { ok: false, reason: "missing" };
  if (isFull(s)) return { ok: false, reason: "full" };
  const newId = `s${s.nextSeq}`;
  const copy: ShelfRow = {
    id: newId,
    name: cutName(`${source.name} copy`),
    take: source.take,
    form: source.form,
    bars: source.bars,
    editedAt: clampTime(at),
  };
  const songs = [...s.songs.slice(0, at0 + 1), copy, ...s.songs.slice(at0 + 1)];
  return { ok: true, id: newId, shelf: { ...s, active: newId, nextSeq: s.nextSeq + 1, songs } };
}

export function renameSong(s: ShelfIndex, id: string, raw: string): RenameResult {
  if (!s.songs.some((r) => r.id === id)) return { ok: false, reason: "missing" };
  const cleaned = cleanSongName(raw);
  if (!cleaned.ok) return cleaned;
  return {
    ok: true,
    shelf: { ...s, songs: s.songs.map((r) => (r.id === id ? { ...r, name: cleaned.name } : r)) },
  };
}

/** Makes a listed song the Active_Song; any other id leaves the shelf as it is. */
export function switchSong(s: ShelfIndex, id: string): ShelfIndex {
  if (!s.songs.some((r) => r.id === id)) return s;
  return s.active === id ? s : { ...s, active: id };
}

/** Removes a song. The next row becomes active, else the previous, else none. */
export function deleteSong(s: ShelfIndex, id: string): DeleteResult | null {
  const index = s.songs.findIndex((r) => r.id === id);
  const removed = s.songs[index];
  if (index < 0 || removed === undefined) return null;
  const songs = [...s.songs.slice(0, index), ...s.songs.slice(index + 1)];
  let active = s.active;
  if (s.active === id) {
    const neighbour = songs[index] ?? songs[index - 1];
    active = neighbour === undefined ? null : neighbour.id;
  }
  return { shelf: { ...s, active, songs }, removed, index };
}

/** Puts a deleted row back at its former index (clamped) and makes it active. */
export function restoreSong(s: ShelfIndex, removed: ShelfRow, index: number): RestoreResult {
  if (isFull(s)) return { ok: false, reason: "full" };
  if (s.songs.some((r) => r.id === removed.id)) return { ok: false, reason: "id-taken" };
  const at = Math.min(s.songs.length, Math.max(0, Number.isFinite(index) ? Math.trunc(index) : 0));
  const songs = [...s.songs.slice(0, at), removed, ...s.songs.slice(at)];
  return { ok: true, shelf: { ...s, active: removed.id, songs } };
}

/** An edit: stores the new Bar count and the edited time. */
export function touchSong(s: ShelfIndex, id: string, bars: number, at: number): ShelfIndex {
  if (!s.songs.some((r) => r.id === id)) return s;
  return {
    ...s,
    songs: s.songs.map((r) => (r.id === id ? { ...r, bars: clampBars(bars), editedAt: clampTime(at) } : r)),
  };
}

/** What "Hear it built" does. It never removes or replaces a listed song. */
export function hearPlan(s: ShelfIndex): HearPlan {
  if (s.songs.length === 0) return { kind: "write-take-1" };
  if (s.songs.length >= SHELF_CAP) return { kind: "play-active", reason: "shelf-full" };
  return { kind: "add-take", take: s.nextTake };
}
