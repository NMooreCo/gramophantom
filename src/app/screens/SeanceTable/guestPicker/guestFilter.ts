// Pure rules of the Guest_Picker (guest-spirits R2, R3). No I/O, no clock, no DOM.
// Nothing here decides rights: the Worker's listing already says which records are cleared today.
import type { ListItem, RecordDetail } from "../../../api/index.js";
import { ribbonsOf } from "../../../lib/seance.js";
import type { Ribbon } from "../../../lib/seance.js";

export interface CrateListing {
  crate: string;
  name: string;
  records: readonly ListItem[];
}

export const NO_MATCH = "No cleared record matches";
export const LISTING_FAILED = "The shop did not answer. Nothing was borrowed.";
export const DETAIL_FAILED = "That record is not on the table. Nothing was borrowed.";
export const NO_SPIRIT = "No spirit of this record came through cleanly";
export const PUBLIC_DOMAIN_LINE = "Public domain in the US, our reading of US law, not legal advice.";

/**
 * The records to offer: exactly those the listing marks `cleared`, never the host, matching the search
 * text in title, artist or style (case ignored), grouped by crate in the listing's order. With the guest
 * limit reached, only `only` (the Project's own guests) may be offered.
 */
export function filterListings(
  crates: readonly CrateListing[],
  hostId: string,
  search: string,
  only?: ReadonlySet<string>,
): CrateListing[] {
  const q = search.trim().toLowerCase();
  const seen = new Set<string>();
  const out: CrateListing[] = [];
  for (const c of crates) {
    const records = c.records.filter((r) => {
      if (r.status !== "cleared" || r.id === hostId || seen.has(r.id)) return false;
      if (only !== undefined && !only.has(r.id)) return false;
      if (q !== "" && !`${r.title}\n${r.artist}\n${r.style}`.toLowerCase().includes(q)) return false;
      seen.add(r.id);
      return true;
    });
    if (records.length > 0) out.push({ crate: c.crate, name: c.name, records });
  }
  return out;
}

/** voice, band and each instrument that came through; never the original, clean or dust takes. */
export function listGuestSpirits(detail: Pick<RecordDetail, "stems" | "withheld">): Ribbon[] {
  const withheld = new Set((detail.withheld ?? []).map((w) => w.kind));
  return ribbonsOf(detail.stems).filter((r) => !withheld.has(r.kind));
}
