// The "Why it's free" card, built only from a record's stored evidence and the rights gate's own rule text.
// No per-record prose is written here. Pure: data in, data out. It decides nothing about rights; it only
// lays out what the Worker already sent (the gate's verdict, the rule names, the stored evidence).

import type { EvidenceItem, RecordDetail } from "../api/index.js";

/**
 * The gate's rule text, word for word from the provenance builder (src/catalog/provenance.ts, RULE_TEXT).
 * The app never imports catalog code, so the text is copied here and tests/app/lib/whyFree.test.ts checks
 * that each line still appears in that file.
 */
export const RULE_TEXT: Readonly<Record<string, string>> = {
  "pre-1923": "A recording first issued before 1923 is free in the US.",
  "1923-1946":
    "A recording issued from 1923 to 1946 is protected for 100 years after publication (95 plus 5), so it is free on January 1 of the issue year plus 101.",
  "after-1946": "A recording issued after 1946 is locked.",
  "song-term":
    "A song is protected for 95 years from the year first published or registered in the US, so it is free on January 1 of that year plus 96.",
  traditional:
    "A traditional tune is free unless someone registered the version on the record as a new song or an arrangement.",
};

/** How many pieces of evidence the card quotes per block; the rest are in the provenance file. */
export const EVIDENCE_SHOWN = 2;

export interface WhyFreeBlock {
  heading: "The recording" | "The song";
  /** The rule's name as the gate stores it, for example "1923-1946". Null when the API sent none. */
  rule: string | null;
  /** The gate's own text for that rule, or null for a rule this build has no text for. */
  ruleText: string | null;
  /** YYYY-MM-DD, read from the gate's reason line, or null when that line does not carry it. */
  freeOn: string | null;
  /** The evidence quoted on the card, in stored order. */
  items: EvidenceItem[];
  /** How many more pieces of evidence the provenance file carries. */
  more: number;
  /** The evidence notes exactly as stored. */
  notes: string | null;
  /** Song only: composers exactly as stored. */
  composers: string[];
}

export interface WhyFree {
  recording: WhyFreeBlock;
  song: WhyFreeBlock;
  /** The gate's reason line, exactly as the Worker sent it. */
  reason: string;
  /** YYYY-MM-DD the gate was last evaluated. */
  evaluatedOn: string;
}

const DATE = "([0-9]{4}-[0-9]{2}-[0-9]{2})";

/** The two per-side free-on dates in the gate's reason line ("recording free on D, song free on D"), or nulls. */
export function sideDates(reason: string): { recording: string | null; song: string | null } {
  const m = new RegExp(`recording free on ${DATE}, song free on ${DATE}`).exec(reason);
  return m === null ? { recording: null, song: null } : { recording: m[1] ?? null, song: m[2] ?? null };
}

function ruleText(rule: string | null): string | null {
  if (rule === null) return null;
  return Object.hasOwn(RULE_TEXT, rule) ? (RULE_TEXT[rule] ?? null) : null;
}

/** Null when the record has no rights block or no evidence block: the card is not drawn from nothing. */
export interface WhySummary {
  /** One to three plain sentences filled in from the record's own data. */
  sentences: string[];
  /** The first piece of issue evidence, for the "Source" line. */
  source: { kind: string; url: string } | null;
}

/**
 * The short summary shown before the evidence: where and when it was published, since when it is public domain in
 * the US, and the source. The sentences are fixed templates filled with the record's year, the gate's free-on date
 * and the stored evidence kind. Nothing here is written per record.
 */
export function whySummary(record: Pick<RecordDetail, "year" | "rights" | "evidence">, formatDate: (iso: string) => string): WhySummary {
  const sentences: string[] = [record.year > 0 ? `Published in the US in ${record.year}.` : "Published in the US."];
  const freeOn = record.rights?.freeOn ?? null;
  if (freeOn !== null) sentences.push(`Public domain in the US since ${formatDate(freeOn)}.`);
  const first = record.evidence?.issue.items[0];
  return { sentences, source: first === undefined ? null : { kind: first.kind, url: first.url } };
}

export function whyFree(record: Pick<RecordDetail, "rights" | "evidence">): WhyFree | null {
  const { rights, evidence } = record;
  if (rights === undefined || evidence === undefined) return null;
  const dates = sideDates(rights.reason);
  return {
    recording: {
      heading: "The recording",
      rule: rights.rule.recording,
      ruleText: ruleText(rights.rule.recording),
      freeOn: dates.recording,
      items: evidence.issue.items.slice(0, EVIDENCE_SHOWN),
      more: Math.max(0, evidence.issue.items.length - EVIDENCE_SHOWN),
      notes: evidence.issue.notes,
      composers: [],
    },
    song: {
      heading: "The song",
      rule: rights.rule.song,
      ruleText: ruleText(rights.rule.song),
      freeOn: dates.song,
      items: evidence.song.items.slice(0, EVIDENCE_SHOWN),
      more: Math.max(0, evidence.song.items.length - EVIDENCE_SHOWN),
      notes: evidence.song.notes,
      composers: evidence.song.composers,
    },
    reason: rights.reason,
    evaluatedOn: rights.evaluatedOn,
  };
}
