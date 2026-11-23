// Crate lists, search and arrivals. Pure.
//
// Every function here filters only on the Policy's `listing` decision and holds no
// rights or visibility rule of its own.

import { calendarToText } from "./d1-mapping.js";
import type { Policy } from "./policy.js";
import { CRATE_NAMES, CRATES } from "./types.js";
import type { CalendarDate } from "../rights/index.js";
import { parseStemKind } from "./types.js";
import type {
  Crate,
  CrateSummary,
  Decoded,
  ListItem,
  SideAssessment,
  StemRow,
  StoredDisc,
  StoredSide,
} from "./types.js";

export interface AssessedSide {
  disc: StoredDisc;
  side: StoredSide;
  assessment: SideAssessment;
}

/** Assesses every decoded disc with the Policy. A disc that did not decode contributes nothing. */
export function assessedSides(
  discs: ReadonlyArray<Decoded<StoredDisc>>,
  date: CalendarDate,
  policy: Pick<Policy, "assessDisc">,
): AssessedSide[] {
  const out: AssessedSide[] = [];
  for (const decoded of discs) {
    if (!decoded.ok) continue;
    const { sides: assessments } = policy.assessDisc(decoded, date);
    for (const side of decoded.value.sides) {
      const assessment = assessments.find((a) => a.sideId === side.id);
      if (assessment !== undefined) out.push({ disc: decoded.value, side, assessment });
    }
  }
  return out;
}

/** The list item for a side, or `null` when the Policy does not list it. */
export function toListItem(x: AssessedSide): ListItem | null {
  const listing = x.assessment.listing;
  if (!listing.allow) return null;
  const year = x.disc.issueYear;
  if (year === null) return null;
  const item: ListItem = {
    id: x.side.id,
    artist: x.side.performers,
    title: x.side.title,
    year: year.value,
    style: CRATE_NAMES[x.side.crate],
    status: listing.value.status,
  };
  if (listing.value.status === "arriving") item.freeOn = calendarToText(listing.value.freeOn);
  if (x.side.rating === "mild" && x.side.contentNote !== null) item.contentNote = x.side.contentNote;
  return item;
}

function byId(a: ListItem, b: ListItem): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function items(sides: readonly AssessedSide[]): ListItem[] {
  const out: ListItem[] = [];
  for (const s of sides) {
    const item = toListItem(s);
    if (item !== null) out.push(item);
  }
  return out.sort(byId);
}

/** The five crates, in a fixed order, each with the number of listed records. */
export function crateCounts(sides: readonly AssessedSide[]): CrateSummary[] {
  const listed = sides.filter((s) => toListItem(s) !== null);
  return CRATES.map((crate) => ({
    crate,
    name: CRATE_NAMES[crate],
    count: listed.filter((s) => s.side.crate === crate).length,
  }));
}

export function crateList(sides: readonly AssessedSide[], crate: Crate): ListItem[] {
  return items(sides.filter((s) => s.side.crate === crate));
}

/** Case-insensitive match on title, performers and personnel, over the trimmed query. */
export function search(sides: readonly AssessedSide[], query: string): ListItem[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [];
  return items(
    sides.filter(
      (s) =>
        s.side.title.toLowerCase().includes(q) ||
        s.side.performers.toLowerCase().includes(q) ||
        s.side.personnel.some((p) => p.toLowerCase().includes(q)),
    ),
  );
}

/** Listed records whose free-on date is January 1 of `year`. */
export function arrivals(sides: readonly AssessedSide[], year: number): ListItem[] {
  return items(
    sides.filter((s) => {
      const listing = s.assessment.listing;
      if (!listing.allow) return false;
      const f = listing.value.freeOn;
      return f.year === year && f.month === 1 && f.day === 1;
    }),
  );
}

/**
 * The separable kinds that were withheld and have no published row, as `{ kind }` only.
 * Order: voice, band, then instruments in row order. Reads only `status` and `kind`.
 */
export function withheldListing(rows: readonly StemRow[]): { kind: string }[] {
  const published = new Set<string>();
  for (const row of rows) {
    if (row.status === "published") published.add(row.kind);
  }
  const seen = new Set<string>();
  const instruments: string[] = [];
  for (const row of rows) {
    if (row.status !== "withheld") continue;
    const kind = parseStemKind(row.kind);
    if (kind === null) continue;
    if (kind !== "voice" && kind !== "band" && !kind.startsWith("instrument-")) continue;
    if (published.has(kind) || seen.has(kind)) continue;
    seen.add(kind);
    if (kind.startsWith("instrument-")) instruments.push(kind);
  }
  const out: { kind: string }[] = [];
  if (seen.has("voice")) out.push({ kind: "voice" });
  if (seen.has("band")) out.push({ kind: "band" });
  for (const kind of instruments) out.push({ kind });
  return out;
}
