// Conversion between D1 rows and domain objects. Explicit and strict.
//
// Never use truthiness for a fact: true is 1, false is 0, null is NULL, and each
// reads back unchanged. A value outside its allowed set makes the whole disc fail
// to decode, and the Policy then refuses both sides.

import type { CalendarDate, ConfidenceLevel, Confident, LockReason, RecordingRuleLabel, SongRuleLabel } from "../rights/index.js";
import { CRATES, RATINGS, parseStemFormat, parseStemKind, STEM_STATUSES } from "./types.js";
import type {
  Crate,
  Decoded,
  Evidence,
  Rating,
  StemRow,
  StemStatus,
  StoredDisc,
  StoredResult,
  StoredSide,
} from "./types.js";

/** Marker for a stored value that is outside its allowed set. */
export const BAD: unique symbol = Symbol("bad");
export type Bad = typeof BAD;

type Row = Record<string, unknown>;

// ─── Booleans ────────────────────────────────────────────────────────────────

export function encodeBool(v: boolean | null): 0 | 1 | null {
  if (v === true) return 1;
  if (v === false) return 0;
  if (v === null) return null;
  throw new TypeError("encodeBool: expected a boolean or null");
}

export function decodeBool(x: unknown): boolean | null | Bad {
  if (x === 1) return true;
  if (x === 0) return false;
  if (x === null) return null;
  return BAD;
}

// ─── Facts ───────────────────────────────────────────────────────────────────

export function isConfidence(x: unknown): x is ConfidenceLevel {
  return x === "high" || x === "medium" || x === "low";
}

export function encodeFact<T>(f: Confident<T> | null): { value: T | null; conf: ConfidenceLevel | null } {
  if (f === null) return { value: null, conf: null };
  if (!isConfidence(f.confidence)) throw new TypeError("encodeFact: bad confidence");
  return { value: f.value, conf: f.confidence };
}

/**
 * Reads a fact from its value and confidence columns. Both `null` means "not
 * researched". Exactly one `null`, a bad confidence or a bad value is `BAD`.
 */
export function decodeFact<T>(
  value: unknown,
  conf: unknown,
  parse: (x: unknown) => T | Bad,
): Confident<T> | null | Bad {
  if (value === null && conf === null) return null;
  if (value === null || conf === null) return BAD;
  if (!isConfidence(conf)) return BAD;
  const v = parse(value);
  if (v === BAD) return BAD;
  return { value: v, confidence: conf };
}

export const parseYear = (x: unknown): number | Bad =>
  typeof x === "number" && Number.isInteger(x) && x >= 1800 && x <= 2100 ? x : BAD;

export const parseNonNullBool = (x: unknown): boolean | Bad => (x === 1 ? true : x === 0 ? false : BAD);

export const parseText = (x: unknown): string | Bad => (typeof x === "string" ? x : BAD);

// ─── Version registration (the one fact with an inner null) ─────────────────

export type VersionRegistration = Confident<{ year: number } | null> | null;

export function encodeVersionRegistration(vr: VersionRegistration): {
  state: "unchecked" | "none" | "registered";
  year: number | null;
  conf: ConfidenceLevel | null;
} {
  if (vr === null) return { state: "unchecked", year: null, conf: null };
  if (!isConfidence(vr.confidence)) throw new TypeError("encodeVersionRegistration: bad confidence");
  if (vr.value === null) return { state: "none", year: null, conf: vr.confidence };
  return { state: "registered", year: vr.value.year, conf: vr.confidence };
}

export function decodeVersionRegistration(state: unknown, year: unknown, conf: unknown): VersionRegistration | Bad {
  if (state === "unchecked") {
    return year === null && conf === null ? null : BAD;
  }
  if (!isConfidence(conf)) return BAD;
  if (state === "none") {
    return year === null ? { value: null, confidence: conf } : BAD;
  }
  if (state === "registered") {
    const y = parseYear(year);
    return y === BAD ? BAD : { value: { year: y }, confidence: conf };
  }
  return BAD;
}

// ─── Dates ───────────────────────────────────────────────────────────────────

export function calendarToText(d: CalendarDate): string {
  const pad = (n: number, width: number): string => String(n).padStart(width, "0");
  return `${pad(d.year, 4)}-${pad(d.month, 2)}-${pad(d.day, 2)}`;
}

export function textToCalendar(s: unknown): CalendarDate | Bad {
  if (typeof s !== "string") return BAD;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m === null) return BAD;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return BAD;
  return { year, month, day };
}

// ─── Small decoders ──────────────────────────────────────────────────────────

const nullableText = (x: unknown): string | null | Bad => (x === null ? null : typeof x === "string" ? x : BAD);

function parseJson(x: unknown): unknown | Bad {
  if (typeof x !== "string") return BAD;
  try {
    return JSON.parse(x) as unknown;
  } catch {
    return BAD;
  }
}

function stringArray(x: unknown): string[] | Bad {
  const parsed = parseJson(x);
  if (parsed === BAD || !Array.isArray(parsed)) return BAD;
  return parsed.every((e) => typeof e === "string") ? (parsed as string[]) : BAD;
}

function evidenceArray(x: unknown): Evidence[] | Bad {
  const parsed = parseJson(x);
  if (parsed === BAD || !Array.isArray(parsed)) return BAD;
  const out: Evidence[] = [];
  for (const e of parsed) {
    if (typeof e !== "object" || e === null) return BAD;
    const { url, quote, kind } = e as Record<string, unknown>;
    if (typeof url !== "string" || typeof quote !== "string" || typeof kind !== "string") return BAD;
    out.push({ url, quote, kind });
  }
  return out;
}

const isCrate = (x: unknown): x is Crate => typeof x === "string" && (CRATES as readonly string[]).includes(x);
const isRating = (x: unknown): x is Rating => typeof x === "string" && (RATINGS as readonly string[]).includes(x);

// ─── Disc and side rows ──────────────────────────────────────────────────────

function decodeSide(row: Row, discId: string): StoredSide | Bad {
  const id = row.id;
  if (typeof id !== "string") return BAD;
  if (row.disc_id !== discId) return BAD;
  const position = row.position;
  if (position !== 0 && position !== 1) return BAD;
  if (typeof row.title !== "string" || typeof row.performers !== "string" || typeof row.credit !== "string") {
    return BAD;
  }
  const personnel = stringArray(row.personnel_json);
  const composers = stringArray(row.composers_json);
  const songEvidence = evidenceArray(row.song_evidence_json);
  if (personnel === BAD || composers === BAD || songEvidence === BAD) return BAD;
  const matrix = nullableText(row.matrix);
  const recorded = nullableText(row.recorded);
  const songNotes = nullableText(row.song_notes);
  const contentNote = nullableText(row.content_note);
  if (matrix === BAD || recorded === BAD || songNotes === BAD || contentNote === BAD) return BAD;
  if (!isCrate(row.crate)) return BAD;
  const vocal = parseNonNullBool(row.vocal);
  const withdrawn = parseNonNullBool(row.withdrawn);
  if (vocal === BAD || withdrawn === BAD) return BAD;

  const sourceUrl = decodeFact(row.source_url, row.source_url_conf, parseText);
  const rightsYear = decodeFact(row.rights_year, row.rights_year_conf, parseYear);
  const isTraditional = decodeFact(row.is_traditional, row.is_traditional_conf, parseNonNullBool);
  const versionRegistration = decodeVersionRegistration(row.vr_state, row.vr_year, row.vr_conf);
  if (sourceUrl === BAD || rightsYear === BAD || isTraditional === BAD || versionRegistration === BAD) return BAD;

  // The rating decodes to "invalid" so the Policy can see the bad value and refuse it.
  const rating: Rating | "invalid" = isRating(row.rating) ? row.rating : "invalid";

  let bio: StoredSide["bio"] = null;
  if (row.bio_text === null && row.bio_sources_json === null) {
    bio = null;
  } else if (typeof row.bio_text === "string" && row.bio_sources_json !== null) {
    const sources = stringArray(row.bio_sources_json);
    if (sources === BAD) return BAD;
    bio = { text: row.bio_text, sources };
  } else {
    return BAD;
  }

  return {
    id,
    discId,
    position,
    title: row.title,
    performers: row.performers,
    personnel,
    matrix,
    recorded,
    crate: row.crate,
    vocal,
    sourceUrl,
    song: { composers, rightsYear, isTraditional, versionRegistration },
    songEvidence,
    songNotes,
    rating,
    contentNote,
    credit: row.credit,
    bio,
    withdrawn,
  };
}

export function decodeDisc(row: Row, sideRows: Row[]): Decoded<StoredDisc> {
  const id = typeof row.id === "string" ? row.id : "";
  const sideIds = sideRows.map((r) => (typeof r.id === "string" ? r.id : "")).filter((s) => s !== "");
  const fail = (): Decoded<StoredDisc> => ({ ok: false, id, sideIds });
  try {
    if (id === "") return fail();
    const label = nullableText(row.label);
    const catalogNumber = nullableText(row.catalog_number);
    const issueNotes = nullableText(row.issue_notes);
    const usIssueNotes = nullableText(row.us_issue_notes);
    const issueEvidence = evidenceArray(row.issue_evidence_json);
    const issueYear = decodeFact(row.issue_year, row.issue_year_conf, parseYear);
    const isUSIssue = decodeFact(row.is_us_issue, row.is_us_issue_conf, parseNonNullBool);
    if (
      label === BAD ||
      catalogNumber === BAD ||
      issueNotes === BAD ||
      usIssueNotes === BAD ||
      issueEvidence === BAD ||
      issueYear === BAD ||
      isUSIssue === BAD
    ) {
      return fail();
    }

    const decoded: StoredSide[] = [];
    for (const r of sideRows) {
      const side = decodeSide(r, id);
      if (side === BAD) return fail();
      decoded.push(side);
    }
    decoded.sort((a, b) => a.position - b.position);
    const [first, second] = decoded;
    if (first === undefined || decoded.length > 2 || first.position !== 0) return fail();
    let sides: StoredDisc["sides"];
    if (second === undefined) {
      sides = [first];
    } else {
      if (second.position !== 1) return fail();
      sides = [first, second];
    }
    return {
      ok: true,
      value: { id, label, catalogNumber, issueYear, isUSIssue, issueEvidence, issueNotes, usIssueNotes, sides },
    };
  } catch {
    return fail();
  }
}

// ─── Stem rows ───────────────────────────────────────────────────────────────

export function decodeStem(row: Row): Decoded<StemRow> {
  const id = typeof row.r2_key === "string" ? row.r2_key : "";
  const fail = (): Decoded<StemRow> => ({ ok: false, id });
  try {
    const sideId = row.side_id;
    const kind = parseStemKind(row.kind);
    const format = parseStemFormat(row.format);
    if (typeof sideId !== "string" || kind === null || format === null) return fail();
    if (row.r2_key !== `${sideId}/${kind}.${format}`) return fail();
    const bytes = row.bytes;
    if (typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 0) return fail();
    const sha256 = row.sha256;
    if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) return fail();
    const duration = row.duration_sec;
    if (duration !== null && (typeof duration !== "number" || !Number.isFinite(duration))) return fail();
    const kbps = row.kbps;
    if (kbps !== null && (typeof kbps !== "number" || !Number.isSafeInteger(kbps) || kbps <= 0)) return fail();
    if (typeof row.source_url !== "string") return fail();
    const model = nullableText(row.model);
    const modelVersion = nullableText(row.model_version);
    if (model === BAD || modelVersion === BAD) return fail();
    const settings = parseJson(row.settings_json);
    if (settings === BAD) return fail();
    const quality = row.quality_json === null ? null : parseJson(row.quality_json);
    if (quality === BAD) return fail();
    const status = row.status;
    if (typeof status !== "string" || !(STEM_STATUSES as readonly string[]).includes(status)) return fail();
    return {
      ok: true,
      value: {
        sideId,
        kind,
        format,
        r2Key: `${sideId}/${kind}.${format}`,
        bytes,
        sha256,
        durationSec: duration,
        kbps,
        sourceUrl: row.source_url,
        model,
        modelVersion,
        settings,
        quality,
        status: status as StemStatus,
      },
    };
  } catch {
    return fail();
  }
}

// ─── Stored gate results ─────────────────────────────────────────────────────

const RECORDING_RULES: readonly string[] = ["pre-1923", "1923-1946", "after-1946"];
const SONG_RULES: readonly string[] = ["song-term", "traditional"];
const LOCK_REASONS: readonly string[] = [
  "foreign",
  "out-of-scope",
  "missing",
  "uncertain",
  "recording-term-running",
  "song-term-running",
];

function nullableDate(x: unknown): CalendarDate | null | Bad {
  return x === null ? null : textToCalendar(x);
}

function nullableLabel(x: unknown, allowed: readonly string[]): string | null | Bad {
  if (x === null) return null;
  return typeof x === "string" && allowed.includes(x) ? x : BAD;
}

/** A stored result has the same shape as a gate result: no `lockReason` or `freeOn` when NULL. */
export function rowToResult(row: Row): Decoded<StoredResult> {
  const id = typeof row.side_id === "string" ? row.side_id : "";
  const fail = (): Decoded<StoredResult> => ({ ok: false, id });
  try {
    if (id === "") return fail();
    const status = row.status;
    if (status !== "cleared" && status !== "locked") return fail();
    const recordingRule = nullableLabel(row.recording_rule, RECORDING_RULES);
    const songRule = nullableLabel(row.song_rule, SONG_RULES);
    const lockReason = nullableLabel(row.lock_reason, LOCK_REASONS);
    const recordingFreeOn = nullableDate(row.recording_free_on);
    const songFreeOn = nullableDate(row.song_free_on);
    const freeOn = nullableDate(row.free_on);
    const evaluatedOn = textToCalendar(row.evaluated_on);
    if (
      recordingRule === BAD ||
      songRule === BAD ||
      lockReason === BAD ||
      recordingFreeOn === BAD ||
      songFreeOn === BAD ||
      freeOn === BAD ||
      evaluatedOn === BAD ||
      typeof row.reason !== "string"
    ) {
      return fail();
    }
    if ((status === "cleared") !== (lockReason === null)) return fail();
    const result: StoredResult = {
      sideId: id,
      status,
      recordingRule: recordingRule as RecordingRuleLabel | null,
      recordingFreeOn,
      songRule: songRule as SongRuleLabel | null,
      songFreeOn,
      reason: row.reason,
      evaluatedOn,
    };
    if (lockReason !== null) result.lockReason = lockReason as LockReason;
    if (freeOn !== null) result.freeOn = freeOn;
    return { ok: true, value: result };
  } catch {
    return fail();
  }
}
