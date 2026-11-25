// Guest_Entry rules for guest-spirits: a Project lists the records its Pads borrow from.
// Pure: no I/O, no clock, no DOM. Every validator returns a result and never throws.
import type { PadBank } from "./padBank.js";

export const MAX_GUESTS = 8;
export const MAX_GUEST_STEMS = 12;
export const MAX_GUEST_TEXT = 120;
export const MAX_GUEST_ID = 100;

/** The Worker's record id pattern (catalog/types.ts ID_PATTERN), repeated here to keep this module a leaf. */
export const GUEST_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,99}$/;
const GUEST_KIND = /^(?:voice|band|instrument-[a-z0-9][a-z0-9-]{0,52})$/;

export interface GuestEntry {
  id: string;
  title: string;
  artist: string;
  /** The Guest_Spirit kinds the Project uses: 1 to 12, unique. */
  stems: readonly string[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function validGuestId(id: unknown): id is string {
  return typeof id === "string" && GUEST_ID_PATTERN.test(id);
}

/** voice, band or instrument-<name>: the kinds a Lane can have (never original, clean or dust). */
export function validGuestKind(kind: unknown): kind is string {
  return typeof kind === "string" && GUEST_KIND.test(kind);
}

function validText(t: unknown): t is string {
  return typeof t === "string" && t.length >= 1 && t.length <= MAX_GUEST_TEXT;
}

export function validateGuestEntry(v: unknown, hostRecordId?: string): GuestEntry | null {
  try {
    if (!isRecord(v)) return null;
    const { id, title, artist, stems } = v;
    if (!validGuestId(id) || id === hostRecordId) return null;
    if (!validText(title) || !validText(artist)) return null;
    if (!Array.isArray(stems) || stems.length < 1 || stems.length > MAX_GUEST_STEMS) return null;
    const seen = new Set<string>();
    for (const s of stems as unknown[]) {
      if (!validGuestKind(s) || seen.has(s)) return null;
      seen.add(s);
    }
    return { id, title, artist, stems: [...seen] };
  } catch {
    return null;
  }
}

/** At most 8 entries, unique ids, none equal to the host. Null when anything is refused. */
export function validateGuests(v: unknown, hostRecordId?: string): GuestEntry[] | null {
  if (!Array.isArray(v) || v.length > MAX_GUESTS) return null;
  const out: GuestEntry[] = [];
  const ids = new Set<string>();
  for (const e of v as unknown[]) {
    const g = validateGuestEntry(e, hostRecordId);
    if (g === null || ids.has(g.id)) return null;
    ids.add(g.id);
    out.push(g);
  }
  return out;
}

/** Record ids that Pads borrow from, in order of first use (banks in order, Pads in order). */
export function usedGuestIds(banks: readonly PadBank[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const b of banks) {
    for (const p of b.pads) {
      const r = p?.slice.record;
      if (r !== undefined && !seen.has(r)) {
        seen.add(r);
        out.push(r);
      }
    }
  }
  return out;
}

/** The kinds a record is borrowed as, across all banks, in first-use order. */
export function usedGuestKinds(banks: readonly PadBank[], id: string): string[] {
  const out: string[] = [];
  for (const b of banks) {
    for (const p of b.pads) {
      if (p !== null && p.slice.record === id && !out.includes(p.slice.lane)) out.push(p.slice.lane);
    }
  }
  return out;
}

/** Adds the entry, or adds the kind to an existing entry. Order is first use. */
export function upsertGuestEntry(
  guests: readonly GuestEntry[],
  guest: { id: string; title: string; artist: string },
  kind: string,
): readonly GuestEntry[] {
  const at = guests.findIndex((g) => g.id === guest.id);
  if (at < 0) {
    if (guests.length >= MAX_GUESTS) return guests;
    return [...guests, { id: guest.id, title: guest.title, artist: guest.artist, stems: [kind] }];
  }
  const cur = guests[at] as GuestEntry;
  if (cur.stems.includes(kind) || cur.stems.length >= MAX_GUEST_STEMS) return guests;
  return guests.map((g, i) => (i === at ? { ...g, stems: [...g.stems, kind] } : g));
}

/** Keeps only entries that a Pad uses, ordered by first use. A used id with no entry is skipped. */
export function pruneUnusedGuests(guests: readonly GuestEntry[], banks: readonly PadBank[]): readonly GuestEntry[] {
  const out: GuestEntry[] = [];
  for (const id of usedGuestIds(banks)) {
    const g = guests.find((e) => e.id === id);
    if (g !== undefined) out.push(g);
  }
  return out;
}

/** Every Pad's Guest_Ref must name an entry. Returns true when all do. */
export function guestRefsResolve(banks: readonly PadBank[], guests: readonly GuestEntry[]): boolean {
  const ids = new Set(guests.map((g) => g.id));
  return banks.every((b) => b.pads.every((p) => p === null || p.slice.record === undefined || ids.has(p.slice.record)));
}

export const MAX_GUEST_SHORT_TITLE = 24;

/**
 * 1 to 24 characters, never empty, never an ellipsis, deterministic, unchanged when it fits. A subtitle after
 * " (" or a comma is dropped first; then whole words are kept while they fit.
 */
export function guestShortTitle(title: string): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (t.length === 0) return "Record";
  if (t.length <= MAX_GUEST_SHORT_TITLE) return t;
  const head = (t.split(/ \(|,/)[0] ?? t).trim();
  if (head.length > 0 && head.length <= MAX_GUEST_SHORT_TITLE) return head;
  let out = "";
  for (const w of (head.length > 0 ? head : t).split(" ")) {
    const next = out === "" ? w : `${out} ${w}`;
    if (next.length > MAX_GUEST_SHORT_TITLE) break;
    out = next;
  }
  if (out !== "") return out;
  return Array.from(t).slice(0, MAX_GUEST_SHORT_TITLE).join("").trim() || "Record";
}

/** "Down Home Blues: C major +12c, 96 BPM": the Guest_Hint line (guest-spirits R7). Never changes a setting. */
export function guestHintLine(shortTitle: string, musicalKey: string | undefined, tempoBpm: number | undefined): string {
  const key = musicalKey === undefined ? "key unknown" : `key ${musicalKey}`;
  const tempo = tempoBpm === undefined || !Number.isFinite(tempoBpm) || tempoBpm <= 0 ? "tempo unknown" : `${Math.round(tempoBpm)} BPM`;
  return `${shortTitle}: ${key}, ${tempo}`;
}
