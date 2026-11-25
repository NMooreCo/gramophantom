// Stem tempo for the record route. tempo_map_json is {"medianBpm": number}; other keys are ignored.

import type { SqlPort } from "../../catalog/ports.js";

/** The median BPM in a stored tempo map, or null when it is missing, malformed or not a positive finite number. */
export function medianBpmOf(json: string | null): number | null {
  if (typeof json !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null) return null;
    const bpm = (parsed as Record<string, unknown>)["medianBpm"];
    return typeof bpm === "number" && Number.isFinite(bpm) && bpm > 0 ? bpm : null;
  } catch {
    return null;
  }
}

function parseJson(json: unknown): unknown {
  if (typeof json !== "string") return undefined;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return undefined;
  }
}

function isTime(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x) && x >= 0;
}

/** Beat times of a stored tempo map: 2 to 20,000 finite times of 0 or more, strictly increasing; else null. */
export function beatsOf(json: string | null): number[] | null {
  const parsed = parseJson(json);
  if (typeof parsed !== "object" || parsed === null) return null;
  const beats = (parsed as Record<string, unknown>)["beats"];
  if (!Array.isArray(beats) || beats.length < 2 || beats.length > 20000) return null;
  let prev = -Infinity;
  for (const b of beats as unknown[]) {
    if (!isTime(b) || b <= prev) return null;
    prev = b;
  }
  return [...(beats as number[])];
}

/** Stored loop points: 1 to 16 {startSec, endSec} pairs, finite, 0 or more, end after start; else null. */
export function loopPointsOf(json: string | null): { startSec: number; endSec: number }[] | null {
  const parsed = parseJson(json);
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 16) return null;
  const out: { startSec: number; endSec: number }[] = [];
  for (const p of parsed as unknown[]) {
    if (typeof p !== "object" || p === null) return null;
    const { startSec, endSec } = p as Record<string, unknown>;
    if (!isTime(startSec) || !isTime(endSec) || endSec <= startSec) return null;
    out.push({ startSec, endSec });
  }
  return out;
}

const MUSICAL_KEY = /^(?:C|C#|D|D#|E|F|F#|G|G#|A|A#|B) (?:major|minor) ([+-]\d{1,2})c$/;

/** True for `<tonic> <mode> <signed whole cents>c`, sharps only, cents from -50 to +50. */
export function isValidMusicalKey(text: unknown): text is string {
  if (typeof text !== "string") return false;
  const m = MUSICAL_KEY.exec(text);
  if (m === null) return false;
  const cents = Number(m[1]);
  return Number.isInteger(cents) && cents >= -50 && cents <= 50;
}

export interface StemMarks {
  musicalKey?: string;
  bpm?: number;
  beats?: number[];
  loopPoints?: { startSec: number; endSec: number }[];
}

/** Published stems of one side, keyed `kind/format`, with each valid mark; each column is parsed on its own. */
export async function loadStemMarks(db: SqlPort, sideId: string): Promise<Map<string, StemMarks>> {
  const rows = await db.all(
    "SELECT kind, format, tempo_map_json, loop_points_json, musical_key FROM stems WHERE side_id = ? AND status = 'published'",
    [sideId],
  );
  const marks = new Map<string, StemMarks>();
  for (const row of rows) {
    const tempo = typeof row["tempo_map_json"] === "string" ? row["tempo_map_json"] : null;
    const loops = typeof row["loop_points_json"] === "string" ? row["loop_points_json"] : null;
    const bpm = medianBpmOf(tempo);
    const beats = beatsOf(tempo);
    const loopPoints = loopPointsOf(loops);
    const entry: StemMarks = {};
    if (isValidMusicalKey(row["musical_key"])) entry.musicalKey = row["musical_key"];
    if (bpm !== null) entry.bpm = bpm;
    if (beats !== null) entry.beats = beats;
    if (loopPoints !== null) entry.loopPoints = loopPoints;
    marks.set(`${String(row["kind"])}/${String(row["format"])}`, entry);
  }
  return marks;
}

/** Published stems of one side that have a usable tempo, keyed `kind/format`. */
export async function loadStemTempos(db: SqlPort, sideId: string): Promise<Map<string, number>> {
  const rows = await db.all(
    "SELECT kind, format, tempo_map_json FROM stems WHERE side_id = ? AND status = 'published'",
    [sideId],
  );
  const tempos = new Map<string, number>();
  for (const row of rows) {
    const bpm = medianBpmOf(typeof row["tempo_map_json"] === "string" ? row["tempo_map_json"] : null);
    if (bpm !== null) tempos.set(`${String(row["kind"])}/${String(row["format"])}`, bpm);
  }
  return tempos;
}
