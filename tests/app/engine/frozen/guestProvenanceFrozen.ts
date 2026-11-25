// mixing-desk task 1.1: FROZEN copy of src/app/audio/guestProvenance.ts taken from HEAD before any edit (the Frozen_Reference).
// Only the import paths differ. Never imported by src/. Never edited: see frozen-manifest.json.
// Which records are heard in a bounce (guest-spirits R11, R12). Pure: no I/O, no clock, no DOM.
// A Guest_Record is audible when at least one scheduled Pad hit plays one of its spirits and the
// record is not an Unavailable_Guest. The host is always listed by the caller, first.
import type { ScheduledEvent } from "../../../../src/app/audio/bounceSchedule.js";
import type { GuestEntry } from "../../../../src/app/audio/guestEntry.js";
import type { PadBank } from "../../../../src/app/audio/padBank.js";
import { resolvePadRef } from "../../../../src/app/audio/padStepRow.js";

/** Pad hits per guest record id, over the given events. */
export function guestHits(events: readonly ScheduledEvent[], banks: readonly PadBank[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of events) {
    if (e.kind !== "pad") continue;
    const rec = resolvePadRef(banks, { bank: e.bankId, pad: e.padIndex })?.slice.record;
    if (rec !== undefined) out.set(rec, (out.get(rec) ?? 0) + 1);
  }
  return out;
}

/** The kinds each guest record is played as in the events. */
export function guestKindsUsed(events: readonly ScheduledEvent[], banks: readonly PadBank[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const e of events) {
    if (e.kind !== "pad") continue;
    const slice = resolvePadRef(banks, { bank: e.bankId, pad: e.padIndex })?.slice;
    if (slice?.record === undefined) continue;
    const list = out.get(slice.record) ?? [];
    if (!list.includes(slice.lane)) list.push(slice.lane);
    out.set(slice.record, list);
  }
  return out;
}

/** The Guest_Entries heard in the bounce, in the Project's guest order. */
export function audibleGuests(
  events: readonly ScheduledEvent[],
  banks: readonly PadBank[],
  guests: readonly GuestEntry[],
  unavailable: ReadonlySet<string>,
): GuestEntry[] {
  const hits = guestHits(events, banks);
  return guests.filter((g) => (hits.get(g.id) ?? 0) > 0 && !unavailable.has(g.id));
}

/** Pad hits that render as silence because their record is unavailable. */
export function silentGuestHits(
  events: readonly ScheduledEvent[],
  banks: readonly PadBank[],
  unavailable: ReadonlySet<string>,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const [id, n] of guestHits(events, banks)) if (unavailable.has(id)) out.set(id, n);
  return out;
}

/** The sentence under the Bounce dialog for one silent record. */
export function silentHitsText(hits: number, shortTitle: string): string {
  return `${hits} pad ${hits === 1 ? "hit" : "hits"} from ${shortTitle} ${hits === 1 ? "was" : "were"} silent because the record is not available`;
}

export const CLOSING_SENTENCE = "This is our reading of US law, not legal advice.";

/** Drops a section's closing note (its last non-empty line, when that line holds the closing sentence). */
export function stripClosing(text: string): string {
  const lines = text.replace(/\s+$/, "").split("\n");
  const last = lines[lines.length - 1] ?? "";
  if (!last.includes(CLOSING_SENTENCE)) return text.replace(/\s+$/, "");
  lines.pop();
  return lines.join("\n").replace(/\s+$/, "");
}

export interface GuestSection {
  entry: GuestEntry;
  /** The kinds of this record that were used in the bounce. */
  kinds: readonly string[];
  /** The Worker's provenance text for the record, unchanged. */
  text: string;
}

/**
 * One Provenance_File: the host's text first, then each guest's, with one closing sentence after the last.
 * With no guest the host text is returned byte for byte (R12.6).
 */
export function combineProvenance(hostText: string, sections: readonly GuestSection[]): string {
  if (sections.length === 0) return hostText;
  const total = sections.length + 1;
  const head = [`This bounce uses ${total} records: the host record first, then ${sections.length} borrowed ${sections.length === 1 ? "record" : "records"}.`];
  for (const s of sections) head.push(`Borrowed: ${s.entry.title} (${s.entry.artist}), spirits used: ${s.kinds.join(", ")}.`);
  const parts = [stripClosing(hostText), ...sections.map((s, i) => (i === sections.length - 1 ? s.text.replace(/\s+$/, "") : stripClosing(s.text)))];
  return `${head.join("\n")}\n\n${parts.join("\n\n---\n\n")}\n`;
}

/** The record ids listed in a combined Provenance_File's header, in order after the host. */
export function borrowedIdsOf(sections: readonly GuestSection[]): string[] {
  return sections.map((s) => s.entry.id);
}
