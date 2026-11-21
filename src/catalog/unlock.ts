// Unlock planning. Pure: no I/O, no clock.
//
// For one disc, ask the Policy about every side. A two-sided disc is evaluated as a disc by
// `policy.assessDisc`, so both sides keep the disc's shared facts. A side that is already
// cleared, or already evaluated for the date, is skipped by `policy.decideUnlock`.

import type { CalendarDate, GateResult } from "../rights/index.js";
import type { Policy } from "./policy.js";
import type { Decoded, StoredDisc, StoredResult } from "./types.js";

export interface SideUpdate {
  sideId: string;
  result: GateResult;
  becameCleared: boolean;
}

export interface DiscUnlockPlan {
  discId: string;
  /** Sides whose stored result must be rewritten. */
  updates: SideUpdate[];
  /** Side ids of a disc that could not be evaluated. Empty when the disc was evaluated. */
  unevaluable: string[];
}

/** A side needs the job's attention when it has no stored result or its stored status is `locked`. */
export function needsUnlockCheck(stored: StoredResult | undefined): boolean {
  return stored === undefined || stored.status === "locked";
}

export function planUnlock(
  disc: Decoded<StoredDisc>,
  results: Map<string, StoredResult>,
  date: CalendarDate,
  policy: Policy,
): DiscUnlockPlan {
  if (!disc.ok) {
    const sideIds = (disc.sideIds ?? []).filter((id) => needsUnlockCheck(results.get(id)));
    return { discId: disc.id, updates: [], unevaluable: sideIds };
  }
  const assessment = policy.assessDisc(disc, date);
  const updates: SideUpdate[] = [];
  for (const side of disc.value.sides) {
    const stored = results.get(side.id);
    if (!needsUnlockCheck(stored)) continue;
    const a = assessment.sides.find((s) => s.sideId === side.id);
    if (a === undefined) {
      throw new Error(`unlock: no assessment for side ${side.id}`);
    }
    const decision = policy.decideUnlock(a, stored ?? null);
    if (decision.action === "update") {
      updates.push({ sideId: side.id, result: decision.result, becameCleared: decision.becameCleared });
    }
  }
  return { discId: disc.value.id, updates, unevaluable: [] };
}
