// Domain types shared by the catalog modules. Pure: no I/O, no Worker globals.

import type {
  CalendarDate,
  Confident,
  GateResult,
  LockReason,
  RecordingRuleLabel,
  SongInput,
  SongRuleLabel,
} from "../rights/index.js";

// ─── Enumerations ────────────────────────────────────────────────────────────

export const RATINGS = ["none", "mild", "serious", "pending"] as const;
export type Rating = (typeof RATINGS)[number];

export const CRATES = ["blues", "hot-jazz", "dance-band", "old-time", "stage-and-parlor"] as const;
export type Crate = (typeof CRATES)[number];

export const CRATE_NAMES: Readonly<Record<Crate, string>> = {
  blues: "Blues",
  "hot-jazz": "Hot Jazz",
  "dance-band": "Dance Band",
  "old-time": "Old-Time",
  "stage-and-parlor": "Stage and Parlor",
};

export const STEM_FORMATS = ["wav", "mp3"] as const;
export type StemFormat = (typeof STEM_FORMATS)[number];

export const STEM_STATUSES = ["published", "withheld"] as const;
export type StemStatus = (typeof STEM_STATUSES)[number];

export type StemKind = "original" | "clean" | "dust" | "voice" | "band" | `instrument-${string}`;

const FIXED_KINDS: readonly string[] = ["original", "clean", "dust", "voice", "band"];
const INSTRUMENT_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Returns the kind when `x` is a valid Stem kind, otherwise `null`. */
export function parseStemKind(x: unknown): StemKind | null {
  if (typeof x !== "string") return null;
  if (FIXED_KINDS.includes(x)) return x as StemKind;
  if (x.startsWith("instrument-")) {
    const name = x.slice("instrument-".length);
    if (name.length >= 1 && name.length <= 40 && INSTRUMENT_NAME.test(name)) {
      return x as StemKind;
    }
  }
  return null;
}

export function parseStemFormat(x: unknown): StemFormat | null {
  return x === "wav" || x === "mp3" ? x : null;
}

export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,99}$/;

export const ARCHIVE_CREDIT_TEXT = "UCSB Library, Discography of American Historical Recordings";

// ─── Decisions ───────────────────────────────────────────────────────────────

/** Internal only. Never sent to a client. Logged as a category. */
export type RefusalReason =
  | "unknown"
  | "malformed"
  | "withdrawn"
  | "rating-serious"
  | "rating-pending"
  | "rating-invalid"
  | "locked"
  | "locked-no-date"
  | "bad-kind"
  | "bad-format"
  | "stem-missing"
  | "stem-withheld"
  | "bad-manifest"
  | "bad-file-field"
  | "checksum-mismatch"
  | "unreadable-file"
  | "missing-model"
  | "missing-version";

export type Decision<T = undefined> =
  | { allow: true; value: T }
  | { allow: false; reason: RefusalReason };

export type Decoded<T> = { ok: true; value: T } | { ok: false; id: string; sideIds?: string[] };

// ─── Stored data ─────────────────────────────────────────────────────────────

export interface Evidence {
  url: string;
  quote: string;
  kind: string;
}

export interface StoredSide {
  id: string;
  discId: string;
  position: 0 | 1;
  title: string;
  performers: string;
  personnel: string[];
  matrix: string | null;
  recorded: string | null;
  crate: Crate;
  vocal: boolean;
  sourceUrl: Confident<string> | null;
  song: SongInput & { composers: string[] };
  songEvidence: Evidence[];
  songNotes: string | null;
  rating: Rating | "invalid";
  contentNote: string | null;
  credit: string;
  bio: { text: string; sources: string[] } | null;
  withdrawn: boolean;
}

export interface StoredDisc {
  id: string;
  label: string | null;
  catalogNumber: string | null;
  issueYear: Confident<number> | null;
  isUSIssue: Confident<boolean> | null;
  issueEvidence: Evidence[];
  issueNotes: string | null;
  usIssueNotes: string | null;
  sides: [StoredSide] | [StoredSide, StoredSide];
}

export interface StemRow {
  sideId: string;
  kind: StemKind;
  format: StemFormat;
  r2Key: string;
  bytes: number;
  sha256: string;
  durationSec: number | null;
  kbps: number | null;
  sourceUrl: string;
  model: string | null;
  modelVersion: string | null;
  settings: unknown;
  quality: unknown | null;
  status: StemStatus;
  tempoMapJson?: string;
  musicalKey?: string;
  loopPointsJson?: string;
}

export interface StoredResult {
  sideId: string;
  status: "cleared" | "locked";
  recordingRule: RecordingRuleLabel | null;
  recordingFreeOn: CalendarDate | null;
  songRule: SongRuleLabel | null;
  songFreeOn: CalendarDate | null;
  lockReason?: LockReason;
  freeOn?: CalendarDate;
  reason: string;
  evaluatedOn: CalendarDate;
}

// ─── Policy results ──────────────────────────────────────────────────────────

export interface ListEntry {
  status: "cleared" | "arriving";
  freeOn: CalendarDate;
}

export interface SideAssessment {
  sideId: string;
  discId: string;
  /** The date the gate was evaluated for. */
  date: CalendarDate;
  /** Visible or not. */
  visibility: Decision<{ rating: "none" | "mild" }>;
  /** `null` when the disc did not decode. */
  gate: GateResult | null;
  /** Listable or not. */
  listing: Decision<ListEntry>;
}

export interface DiscAssessment {
  discId: string;
  sides: SideAssessment[];
}

export type QueueDecision = { action: "separate" } | { action: "transcript" } | { action: "skip" };

export type UnlockDecision =
  | { action: "skip"; reason?: RefusalReason }
  | { action: "update"; result: GateResult; becameCleared: boolean };

export interface PublishInput {
  file: unknown;
  observed: { sha256: string; bytes: number } | null;
  assessment: SideAssessment | null;
}

// ─── Catalog file (gramophantom-catalog/1) ───────────────────────────────────

export const CATALOG_FORMAT = "gramophantom-catalog/1";

export interface CatalogSide {
  id: string;
  title: string;
  performers: string;
  personnel: string[];
  matrix: string | null;
  recorded: string | null;
  crate: Crate;
  vocal: boolean;
  sourceUrl: Confident<string> | null;
  song: SongInput & { composers: string[] };
  songEvidence: Evidence[];
  songNotes: string | null;
  content: { rating: Rating; note: string | null };
  credit: string;
}

export interface CatalogDisc {
  id: string;
  label: string | null;
  catalogNumber: string | null;
  issueYear: Confident<number> | null;
  isUSIssue: Confident<boolean> | null;
  issueEvidence: Evidence[];
  issueNotes: string | null;
  usIssueNotes: string | null;
  sides: [CatalogSide] | [CatalogSide, CatalogSide];
}

export interface CatalogFile {
  format: typeof CATALOG_FORMAT;
  compiled?: string;
  notes?: string;
  discs: CatalogDisc[];
}

// ─── API shapes ──────────────────────────────────────────────────────────────

export interface ListItem {
  id: string;
  artist: string;
  title: string;
  year: number;
  style: string;
  status: "cleared" | "arriving";
  /** YYYY-MM-DD, present when the record is arriving. */
  freeOn?: string;
  contentNote?: string;
}

export interface CrateSummary {
  crate: Crate;
  name: string;
  count: number;
}

export interface RecordResponse extends ListItem {
  sleeve: {
    title: string;
    performers: string;
    personnel: string[];
    year: number;
    label: string | null;
    catalogNumber: string | null;
    recorded: string | null;
    crate: Crate;
  };
  credit: string;
  archiveCredit: { text: typeof ARCHIVE_CREDIT_TEXT; url: string | null };
  bio?: { text: string; sources: string[] };
  evidence: {
    issue: { items: Evidence[]; notes: string | null; usIssueNotes: string | null };
    song: { composers: string[]; items: Evidence[]; notes: string | null };
  };
  rights: {
    rule: { recording: string | null; song: string | null };
    freeOn: string | null;
    reason: string;
    evaluatedOn: string;
  };
  /** Present for a cleared record only; an arriving record has no `stems` key. */
  stems?: {
    kind: string;
    format: string;
    bytes: number;
    url: string;
    tempoBpm?: number;
    musicalKey?: string;
    beats?: number[];
    loopPoints?: { startSec: number; endSec: number }[];
  }[];
  /** Kinds withheld and not published, only on a cleared record, absent when empty. */
  withheld?: { kind: string }[];
}
