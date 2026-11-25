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
/**
 * steady-floor R1: where the hero's featured record stands. `waiting` while anything that can still choose or
 * describe it is loading; `ready` once its detail has loaded; `none` once everything has settled with nothing to show.
 */
export type FeaturedPhase = "waiting" | "ready" | "none";
/** The featured record's detail request. */
export type DetailState = "idle" | "loading" | "ready" | "error";

/**
 * A chosen record is ready with its detail, none when the detail failed, and waiting otherwise. A record still being
 * checked is waiting. No choice is none only once the crates have settled, because a crate still loading may hold
 * the curated record.
 */
export function featuredPhase(choice: FeaturedChoice, cratesSettled: boolean, detail: DetailState): FeaturedPhase {
  if (choice.kind === "chosen") return detail === "ready" ? "ready" : detail === "error" ? "none" : "waiting";
  if (choice.kind === "checking") return "waiting";
  return cratesSettled ? "none" : "waiting";
}

/** steady-floor R2: where the arrivals stand. */
export type ArrivalsPhase = "waiting" | "ready" | "none" | "error";

export function arrivalsPhase(arrivals: { state: "idle" | "loading" | "ready" | "error"; value?: { records: readonly unknown[] } }): ArrivalsPhase {
  if (arrivals.state === "error") return "error";
  if (arrivals.state !== "ready") return "waiting";
  return (arrivals.value?.records.length ?? 0) > 0 ? "ready" : "none";
}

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
