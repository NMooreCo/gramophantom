// The January 1 unlock job. Runs from the scheduled handler at 12:00 UTC.
//
// Re-evaluates every locked side (hidden and withdrawn included) for the US-wide date. A side is
// evaluated at most once per date, so a second run for the same date finds nothing to do.
// One disc is written in one `db.batch`. A disc that fails is left as it was, logged, and counted;
// the other discs carry on. The `unlock_runs` row is written last, with counts that only add up.

import { resultColumns, upsert } from "../../catalog/importer.js";
import { currentUsWideDate } from "../../catalog/clock.js";
import defaultPolicy from "../../catalog/policy.js";
import type { Policy } from "../../catalog/policy.js";
import type { SqlPort } from "../../catalog/ports.js";
import { loadDiscs, loadResults } from "../../catalog/store.js";
import { ID_PATTERN } from "../../catalog/types.js";
import { planUnlock } from "../../catalog/unlock.js";
import { calendarToText } from "../../catalog/d1-mapping.js";
import type { CalendarDate } from "../../rights/index.js";
import { d1SqlPort } from "../d1-store.js";

export interface UnlockDeps {
  policy: Policy;
  /** Receives one JSON line per failure. Defaults to `console.error`. */
  log?: (line: string) => void;
}

export interface UnlockSummary {
  date: CalendarDate;
  evaluated: number;
  becameCleared: number;
  stayedLocked: number;
  failed: string[];
}

const UPSERT_RUN =
  "INSERT INTO unlock_runs (run_date, evaluated, became_cleared, stayed_locked, failed, failed_sides_json) " +
  "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(run_date) DO UPDATE SET " +
  "evaluated = evaluated + excluded.evaluated, became_cleared = became_cleared + excluded.became_cleared, " +
  "stayed_locked = stayed_locked + excluded.stayed_locked, failed = excluded.failed, " +
  "failed_sides_json = excluded.failed_sides_json";

export async function runUnlock(
  db: SqlPort,
  date: CalendarDate,
  deps: UnlockDeps = { policy: defaultPolicy },
): Promise<UnlockSummary> {
  const log = deps.log ?? ((line: string) => console.error(line));
  const logFailure = (id: string, category: string): void => {
    // The id is logged only when it has the id shape, so stored text cannot inject log lines.
    log(JSON.stringify({ event: "unlock-failure", category, id: ID_PATTERN.test(id) ? id : null }));
  };

  const summary: UnlockSummary = { date, evaluated: 0, becameCleared: 0, stayedLocked: 0, failed: [] };
  const [discs, results] = await Promise.all([loadDiscs(db), loadResults(db)]);

  for (const disc of discs) {
    const discId = disc.ok ? disc.value.id : disc.id;
    try {
      const plan = planUnlock(disc, results, date, deps.policy);
      if (plan.unevaluable.length > 0) {
        for (const id of plan.unevaluable) {
          summary.failed.push(id);
          logFailure(id, "undecodable");
        }
        continue;
      }
      if (plan.updates.length === 0) continue;
      await db.batch(
        plan.updates.map((u) => upsert("gate_results", "side_id", resultColumns(u.sideId, u.result, date))),
      );
      for (const u of plan.updates) {
        summary.evaluated++;
        if (u.becameCleared) summary.becameCleared++;
        else summary.stayedLocked++;
      }
    } catch {
      // The batch is one transaction, so this disc's rows are as they were.
      const ids = disc.ok ? disc.value.sides.map((s) => s.id) : (disc.sideIds ?? []);
      for (const id of ids) {
        if (results.get(id)?.status === "cleared") continue;
        summary.failed.push(id);
        logFailure(id, "evaluation-or-write-failed");
      }
      if (ids.length === 0) logFailure(discId, "evaluation-or-write-failed");
    }
  }

  const runDate = calendarToText(date);
  const existing = await db.all("SELECT run_date FROM unlock_runs WHERE run_date = ?", [runDate]);
  const nothingToRecord = summary.evaluated === 0 && summary.failed.length === 0;
  if (!(nothingToRecord && existing.length > 0)) {
    await db.run(UPSERT_RUN, [
      runDate,
      summary.evaluated,
      summary.becameCleared,
      summary.stayedLocked,
      summary.failed.length,
      JSON.stringify([...summary.failed].sort()),
    ]);
  }
  return summary;
}

/** The scheduled handler. The date is the nominal 12:00 UTC time, so a late run still evaluates that date. */
export async function scheduledUnlock(
  controller: { scheduledTime: number },
  env: { DB: D1Database },
  deps: UnlockDeps = { policy: defaultPolicy },
): Promise<UnlockSummary | null> {
  const date = currentUsWideDate(controller.scheduledTime);
  if (date === null) {
    console.error(JSON.stringify({ event: "unlock-failure", category: "bad-clock", id: null }));
    return null;
  }
  return runUnlock(d1SqlPort(env.DB), date, deps);
}
