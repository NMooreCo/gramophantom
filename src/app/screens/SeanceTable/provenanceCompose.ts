// Builds the combined Provenance_File of a Bounce (guest-spirits R12). The text of every record is the
// Worker's own; this only fetches and joins. Nothing here decides rights.
import { combineProvenance } from "../../audio/guestProvenance.js";
import type { GuestSection } from "../../audio/guestProvenance.js";
import type { GuestEntry } from "../../audio/guestEntry.js";

export interface GuestTexts {
  texts: Map<string, string>;
  /** Guests whose provenance could not be fetched (404 or any failure). They are dropped from the file and from the audio. */
  failed: string[];
}

/** One request per guest id. A failed guest is reported, never half-written. */
export async function fetchGuestTexts(ids: readonly string[], fetchProvenance: (id: string) => Promise<string>): Promise<GuestTexts> {
  const texts = new Map<string, string>();
  const failed: string[] = [];
  for (const id of ids) {
    try {
      texts.set(id, await fetchProvenance(id));
    } catch {
      failed.push(id);
    }
  }
  return { texts, failed };
}

/** The file for exactly the given audible guests, in the order given. A guest with no text is left out. */
export function buildProvenanceFile(
  hostText: string,
  audible: readonly { entry: GuestEntry; kinds: readonly string[] }[],
  texts: ReadonlyMap<string, string>,
): string {
  const sections: GuestSection[] = [];
  for (const g of audible) {
    const text = texts.get(g.entry.id);
    if (text !== undefined) sections.push({ entry: g.entry, kinds: g.kinds, text });
  }
  return combineProvenance(hostText, sections);
}
