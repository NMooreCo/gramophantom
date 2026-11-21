// Shared by the routes. Loads one side and has the Policy assess it. No rule lives here.

import { currentUsWideDate } from "../../catalog/clock.js";
import type { SqlPort } from "../../catalog/ports.js";
import { loadDiscBySideId } from "../../catalog/store.js";
import { ID_PATTERN } from "../../catalog/types.js";
import type { RefusalReason, SideAssessment, StoredDisc, StoredSide } from "../../catalog/types.js";
import type { CalendarDate } from "../../rights/index.js";
import type { WorkerDeps } from "../deps.js";

export type SideLookup =
  | { ok: true; disc: StoredDisc; side: StoredSide; assessment: SideAssessment }
  | { ok: false; reason: RefusalReason };

/** The id from a path segment, or `null` when it is not percent-decodable or lacks the id shape. */
export function parseId(segment: string): string | null {
  let text: string;
  try {
    text = decodeURIComponent(segment);
  } catch {
    return null;
  }
  return ID_PATTERN.test(text) ? text : null;
}

/** The US-wide date now, or `null` when the clock gives nothing usable. */
export function today(deps: WorkerDeps): CalendarDate | null {
  return currentUsWideDate(deps.now());
}

/** Loads the side's disc and has the Policy assess it for `date`. D1 and Policy failures propagate. */
export async function lookupSide(db: SqlPort, deps: WorkerDeps, id: string, date: CalendarDate): Promise<SideLookup> {
  const decoded = await loadDiscBySideId(db, id);
  if (decoded === null) return { ok: false, reason: "unknown" };
  if (!decoded.ok) return { ok: false, reason: "malformed" };
  const assessed = deps.policy.assessDisc(decoded, date);
  const assessment = assessed.sides.find((a) => a.sideId === id);
  const side = decoded.value.sides.find((s) => s.id === id);
  if (assessment === undefined || side === undefined) return { ok: false, reason: "malformed" };
  return { ok: true, disc: decoded.value, side, assessment };
}
