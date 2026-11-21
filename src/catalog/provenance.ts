// The Provenance_Builder. Pure: it takes stored facts and a gate result and returns the
// provenance data and its text form. Names and notes are written exactly as stored. It never
// emits an image link, an artist photo or a label logo.

import type { CalendarDate, GateResult } from "../rights/index.js";
import { calendarToText } from "./d1-mapping.js";
import { ARCHIVE_CREDIT_TEXT } from "./types.js";
import type { Evidence, StemRow, StoredDisc, StoredSide } from "./types.js";

export interface ProvenanceRule {
  rule: string | null;
  description: string;
  freeOn: string | null;
}

export interface ProvenanceStem {
  kind: string;
  format: string;
  model: string | null;
  version: string | null;
  settings: unknown;
}

export interface ProvenanceData {
  title: string;
  artist: string;
  players: string[];
  label: string | null;
  catalogNumber: string | null;
  recorded: string | null;
  issueYear: number;
  issueEvidence: Evidence[];
  issueNotes: string | null;
  usIssueNotes: string | null;
  composers: string[];
  songEvidence: Evidence[];
  songNotes: string | null;
  recordingRule: ProvenanceRule;
  songRule: ProvenanceRule;
  reason: string;
  dateEvaluated: string;
  contentNote: string | null;
  stems: ProvenanceStem[];
  transferCredit: { text: string; url: string };
  artistCredit: string;
  closingNote: string;
}

const RULE_TEXT: Readonly<Record<string, string>> = {
  "pre-1923": "A recording first issued before 1923 is free in the US.",
  "1923-1946":
    "A recording issued from 1923 to 1946 is protected for 100 years after publication (95 plus 5), so it is free on January 1 of the issue year plus 101.",
  "after-1946": "A recording issued after 1946 is locked.",
  "song-term":
    "A song is protected for 95 years from the year first published or registered in the US, so it is free on January 1 of that year plus 96.",
  traditional:
    "A traditional tune is free unless someone registered the version on the record as a new song or an arrangement.",
};

function describeRule(rule: { rule: string; freeOn: CalendarDate | null } | null): ProvenanceRule {
  if (rule === null) return { rule: null, description: "No rule was applied.", freeOn: null };
  return {
    rule: rule.rule,
    description: RULE_TEXT[rule.rule] ?? "",
    freeOn: rule.freeOn === null ? null : calendarToText(rule.freeOn),
  };
}

export function closingNote(date: CalendarDate): string {
  return `Public domain in the United States as of ${calendarToText(date)} under the rules above. Other countries may still protect the song. This is our reading of US law, not legal advice.`;
}

/**
 * Builds the provenance data for a side the Policy has already allowed (Visible and cleared).
 * Only Published_Stems are listed.
 */
export function buildProvenance(
  disc: StoredDisc,
  side: StoredSide,
  gate: GateResult,
  stems: readonly StemRow[],
  date: CalendarDate,
): ProvenanceData {
  return {
    title: side.title,
    artist: side.performers,
    players: [...side.personnel],
    label: disc.label,
    catalogNumber: disc.catalogNumber,
    recorded: side.recorded,
    issueYear: disc.issueYear?.value ?? 0,
    issueEvidence: disc.issueEvidence.map((e) => ({ ...e })),
    issueNotes: disc.issueNotes,
    usIssueNotes: disc.usIssueNotes,
    composers: [...side.song.composers],
    songEvidence: side.songEvidence.map((e) => ({ ...e })),
    songNotes: side.songNotes,
    recordingRule: describeRule(gate.recordingRule),
    songRule: describeRule(gate.songRule),
    reason: gate.reason,
    dateEvaluated: calendarToText(date),
    contentNote: side.rating === "mild" ? side.contentNote : null,
    stems: stems
      .filter((s) => s.status === "published")
      .map((s) => ({
        kind: s.kind,
        format: s.format,
        model: s.model,
        version: s.modelVersion,
        settings: s.settings,
      })),
    transferCredit: { text: ARCHIVE_CREDIT_TEXT, url: side.sourceUrl?.value ?? "" },
    artistCredit: side.credit,
    closingNote: closingNote(date),
  };
}

function evidenceLines(items: readonly Evidence[]): string[] {
  return items.map((e) => `  - ${e.url} | "${e.quote}" (${e.kind})`);
}

function ruleLine(label: string, r: ProvenanceRule): string {
  const rule = r.rule === null ? "none" : r.rule;
  const end = r.freeOn === null ? "no end date" : `free on ${r.freeOn}`;
  return `${label}: ${rule}, ${end}. ${r.description}`.trimEnd();
}

/** The plain-text provenance file, lines in the design's order. */
export function renderProvenanceText(p: ProvenanceData): string {
  const lines: string[] = [];
  lines.push(`Title: ${p.title}`);
  lines.push(`Artist: ${p.artist}`);
  lines.push("Players:");
  for (const player of p.players) lines.push(`  - ${player}`);
  lines.push(`Label: ${p.label ?? "not recorded"}`);
  lines.push(`Catalog number: ${p.catalogNumber ?? "not recorded"}`);
  lines.push(`Recorded: ${p.recorded ?? "not recorded"}`);
  lines.push(`Issue year: ${p.issueYear}`);
  lines.push("Issue evidence:");
  lines.push(...evidenceLines(p.issueEvidence));
  if (p.issueNotes !== null) lines.push(`Issue notes: ${p.issueNotes}`);
  if (p.usIssueNotes !== null) lines.push(`US issue notes: ${p.usIssueNotes}`);
  lines.push("Composers:");
  for (const composer of p.composers) lines.push(`  - ${composer}`);
  lines.push("Song evidence:");
  lines.push(...evidenceLines(p.songEvidence));
  if (p.songNotes !== null) lines.push(`Song notes: ${p.songNotes}`);
  lines.push(ruleLine("Recording rule", p.recordingRule));
  lines.push(ruleLine("Song rule", p.songRule));
  lines.push(`Gate reason: ${p.reason}`);
  lines.push(`Date evaluated: ${p.dateEvaluated}`);
  if (p.contentNote !== null) lines.push(`Content note: ${p.contentNote}`);
  lines.push("Stems:");
  for (const s of p.stems) {
    lines.push(`  - ${s.kind}.${s.format} | model: ${s.model ?? ""} | version: ${s.version ?? ""} | settings: ${JSON.stringify(s.settings)}`);
  }
  lines.push(`Transfer: ${p.transferCredit.text} - ${p.transferCredit.url}`);
  lines.push(`Credit: ${p.artistCredit}`);
  lines.push("");
  lines.push(p.closingNote);
  return `${lines.join("\n")}\n`;
}
