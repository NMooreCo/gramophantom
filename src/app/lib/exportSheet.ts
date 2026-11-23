// What the export sheet knows, with no DOM in it: which stems a record offers, whether the export
// control is on, how a visit moves from choosing to finished, and the rule in plain words.

import type { StemInfo } from "../api/index.js";
import { ribbonLabel } from "./seance.js";

/**
 * What the Catalog_API said about a record. Loosely typed on purpose: an unknown status string
 * must offer nothing, and the property tests feed arbitrary strings.
 */
export type RecordAnswer =
  | { kind: string; record: { status: string; stems?: readonly StemInfo[] } }
  | { kind: "refused" };

export interface StemChoice {
  kind: string;
  label: string;
  url: string;
  bytes: number;
}

export interface ExportOffer {
  choices: readonly StemChoice[];
}

const NONE: ExportOffer = { choices: [] };

function order(kind: string): number {
  return kind === "voice" ? 0 : kind === "band" ? 1 : 2;
}

/**
 * The stems a record offers for download: only a cleared record, only wav files that are separated
 * stems, voice then band then instruments in the order listed, one per kind. Anything else offers
 * nothing, whatever `stems` holds.
 */
export function exportOffer(answer: RecordAnswer): ExportOffer {
  if (answer.kind !== "record" || !("record" in answer)) return NONE;
  const { status, stems } = answer.record;
  if (status !== "cleared" || !Array.isArray(stems)) return NONE;
  const seen = new Set<string>();
  const found: StemChoice[] = [];
  for (const s of stems as readonly StemInfo[]) {
    if (s.format !== "wav") continue;
    const label = ribbonLabel(s.kind);
    if (label === null || seen.has(s.kind)) continue;
    seen.add(s.kind);
    found.push({ kind: s.kind, label, url: s.url, bytes: s.bytes });
  }
  // Array.prototype.sort is stable, so instruments keep their listed order.
  found.sort((a, b) => order(a.kind) - order(b.kind));
  return found.length === 0 ? NONE : { choices: found };
}

/**
 * What Escape (the dialog's cancel event) does: while the US-use confirmation shows it dismisses only
 * the confirmation and the sheet stays open; otherwise it closes the sheet.
 */
export function cancelEffect(confirming: boolean): "decline" | "close" {
  return confirming ? "decline" : "close";
}

/** Bytes in one second of the pipeline's WAV: 48 kHz, 24-bit, mono. */
const WAV_BYTES_PER_SECOND = 48000 * 3;
const WAV_HEADER_BYTES = 44;

/**
 * Seconds of audio in a pipeline WAV of this size. Used only when no decoded buffer duration is known.
 * A size that is not a finite number, or smaller than the header, gives 0.
 */
export function wavSeconds(bytes: number): number {
  if (!Number.isFinite(bytes)) return 0;
  return Math.max(0, (bytes - WAV_HEADER_BYTES) / WAV_BYTES_PER_SECOND);
}

/** Seconds as `m:ss`, rounded to the nearest second. */
export function formatDuration(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0;
  const s = total % 60;
  return `${Math.floor(total / 60)}:${s < 10 ? "0" : ""}${s}`;
}

/** A size in KB below one megabyte, otherwise in MB with one decimal. */
export function formatSize(bytes: number): string {
  const b = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (b < 1_000_000) return `${Math.max(1, Math.round(b / 1000))} KB`;
  return `${(b / 1_000_000).toFixed(1)} MB`;
}

export const NO_STEM_HINT = "Choose at least one Stem to leave an offering.";

/** The export control is on only when at least one offered kind is selected. */
export function exportControl(offer: ExportOffer, selected: readonly string[]): { enabled: boolean; hint: string | null } {
  const offered = new Set(offer.choices.map((c) => c.kind));
  const enabled = selected.some((k) => offered.has(k));
  return { enabled, hint: enabled ? null : NO_STEM_HINT };
}

export type FileStatus = { state: "queued" | "working" | "done" } | { state: "failed"; retry: boolean };

export interface ExportState {
  phase: "choosing" | "confirming" | "running" | "finished" | "refused";
  selected: readonly string[];
  confirmed: boolean;
  /** Keyed by "provenance" or a stem kind. */
  files: Readonly<Record<string, FileStatus>>;
}

export type ExportAction =
  | { type: "toggle"; kind: string }
  | { type: "start" }
  | { type: "decline" }
  | { type: "confirm" }
  | { type: "fileStarted"; id: string }
  | { type: "fileDone"; id: string }
  | { type: "fileFailed"; id: string; retry: boolean }
  | { type: "retry"; id: string }
  | { type: "refused" };

/** Files finished out of files chosen, the provenance file counted. */
export function fileCount(files: Readonly<Record<string, FileStatus>>): { done: number; total: number } {
  const all = Object.values(files);
  return { done: all.filter((f) => f.state === "done").length, total: all.length };
}

/** A file's percentage 0 to 100, or null while it is working and its size is unknown. */
export function filePercent(status: FileStatus, fraction: number | null | undefined): number | null {
  if (status.state === "done") return 100;
  if (status.state === "queued") return 0;
  if (status.state === "failed") return fraction === null || fraction === undefined ? 0 : clampPercent(fraction);
  return fraction === null || fraction === undefined ? null : clampPercent(fraction);
}

function clampPercent(fraction: number): number {
  return Math.min(100, Math.max(0, Math.floor(fraction * 100)));
}

export const initialExportState: ExportState = { phase: "choosing", selected: [], confirmed: false, files: {} };

function withFile(state: ExportState, id: string, status: FileStatus): ExportState {
  return { ...state, files: { ...state.files, [id]: status } };
}

/** Whether every file has settled, with the provenance file counted. */
function settled(files: Readonly<Record<string, FileStatus>>): boolean {
  return Object.values(files).every((f) => f.state === "done" || f.state === "failed");
}

export function exportReducer(state: ExportState, action: ExportAction): ExportState {
  switch (action.type) {
    case "toggle": {
      if (state.phase === "running" || state.phase === "refused") return state;
      const selected = state.selected.includes(action.kind)
        ? state.selected.filter((k) => k !== action.kind)
        : [...state.selected, action.kind];
      return { ...state, selected };
    }
    case "start":
      if (state.phase !== "choosing" && state.phase !== "finished") return state;
      if (state.selected.length === 0) return state;
      return { ...state, phase: "confirming" };
    case "decline":
      if (state.phase !== "confirming") return state;
      return { ...state, phase: "choosing", confirmed: false };
    case "confirm": {
      if (state.phase !== "confirming") return state;
      const files: Record<string, FileStatus> = { provenance: { state: "queued" } };
      for (const k of state.selected) files[k] = { state: "queued" };
      return { ...state, phase: "running", confirmed: true, files };
    }
    case "fileStarted":
      if (state.phase !== "running") return state;
      return withFile(state, action.id, { state: "working" });
    case "fileDone": {
      if (state.phase !== "running") return state;
      const next = withFile(state, action.id, { state: "done" });
      return settled(next.files) ? { ...next, phase: "finished" } : next;
    }
    case "fileFailed": {
      if (state.phase !== "running") return state;
      const next = withFile(state, action.id, { state: "failed", retry: action.retry });
      return settled(next.files) ? { ...next, phase: "finished" } : next;
    }
    case "retry": {
      const file = state.files[action.id];
      if (!state.confirmed || !file || file.state !== "failed" || !file.retry) return state;
      return { ...withFile(state, action.id, { state: "queued" }), phase: "running" };
    }
    case "refused":
      return { ...state, phase: "refused", confirmed: false, files: {} };
  }
}

/** The rights block as the sheet reads it. */
export interface RuleInput {
  rule: { recording: string | null; song: string | null };
  freeOn: string | null;
  evaluatedOn: string;
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-01-01" as "January 1, 2026"; anything else comes back as given. */
export function plainDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const month = MONTHS[Number(m[2]) - 1];
  return month === undefined ? iso : `${month} ${Number(m[3])}, ${m[1]}`;
}

function ruleName(rule: string | null): string | null {
  if (rule === null || rule.trim() === "") return null;
  // A span of years such as "1923-1946" reads with an en dash; other rule names read as words.
  const years = /^(\d{4})-(\d{4})$/.exec(rule.trim());
  if (years !== null) return `${years[1]}\u2013${years[2]}`;
  return rule.replaceAll(/[-_]/g, " ");
}

/** The rule applied and the date it was checked, in plain words. */
export function ruleWords(rights: RuleInput): string {
  const recording = ruleName(rights.rule.recording);
  const song = ruleName(rights.rule.song);
  const parts: string[] = [];
  if (recording !== null) parts.push(`the recording rule (${recording})`);
  if (song !== null) parts.push(`the song rule (${song})`);
  const applied = parts.length > 0 ? parts.join(" and ") : "the rights rules";
  const free = rights.freeOn === null ? "" : ` Free in the US since ${plainDate(rights.freeOn)}.`;
  return `Public domain in the US under ${applied}, checked on ${plainDate(rights.evaluatedOn)}.${free}`;
}
