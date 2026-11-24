// The record tonight's hero shows: a short curated list of side ids, then a fallback. Pure.

/**
 * The curated featured side ids, in order. The first one that is on the floor and cleared is shown. To change
 * the featured record, edit this list. Keep it short.
 */
export const FEATURED_SIDE_IDS: readonly string[] = ["columbia-14093-d-down-home-blues"];

export interface FeaturedCandidate {
  id: string;
  status: "cleared" | "arriving";
}

export type FeaturedChoice =
  | { kind: "chosen"; id: string; source: "curated" | "voice-fallback" }
  /** The fallback needs to know which records have a voice stem; these ids have not been checked yet. */
  | { kind: "checking"; ids: readonly string[] }
  | { kind: "none" };

/**
 * Picks the featured record from the cleared records on the floor.
 * 1. The first curated id that is present and cleared.
 * 2. Otherwise the first cleared record, in floor order, whose published kinds include `voice`.
 *    `kindsOf` gives a record's published kinds, or undefined while they are unknown.
 * Records are checked in order, so an unknown record before the first known voice record keeps the choice
 * at "checking" and the caller asks for that record's stems.
 */
export function pickFeatured(
  curated: readonly string[],
  floor: readonly FeaturedCandidate[],
  kindsOf: (id: string) => readonly string[] | undefined,
): FeaturedChoice {
  const cleared = floor.filter((r) => r.status === "cleared");
  const present = new Set(cleared.map((r) => r.id));
  for (const id of curated) if (present.has(id)) return { kind: "chosen", id, source: "curated" };
  const unknown: string[] = [];
  for (const r of cleared) {
    const kinds = kindsOf(r.id);
    if (kinds === undefined) {
      unknown.push(r.id);
      // Everything before this record is known and has no voice, so this record decides the choice.
      return { kind: "checking", ids: unknown };
    }
    if (kinds.includes("voice")) return { kind: "chosen", id: r.id, source: "voice-fallback" };
  }
  return { kind: "none" };
}
