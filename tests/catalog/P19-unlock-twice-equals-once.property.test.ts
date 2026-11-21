import { env } from "cloudflare:workers";
import * as fc from "fast-check";
import { beforeEach, describe, it, expect } from "vitest";
import { toGateRequest } from "../../src/catalog/gate-input.js";
import { resultColumns } from "../../src/catalog/importer.js";
import policy from "../../src/catalog/policy.js";
import type { StoredDisc } from "../../src/catalog/types.js";
import { evaluate, evaluateDisc } from "../../src/rights/index.js";
import type { CalendarDate, GateResult } from "../../src/rights/index.js";
import { runUnlock } from "../../src/worker/cron/unlock.js";
import { d1SqlPort } from "../../src/worker/d1-store.js";
import { storeState, usWideDate } from "./generators.js";
import { resetStorage, seedState } from "./helpers.js";

const db = d1SqlPort(env.DB);
const quiet = { policy, log: () => {} };

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
});

const dumpResults = () => db.all("SELECT * FROM gate_results ORDER BY side_id");
const dumpRuns = () => db.all("SELECT * FROM unlock_runs ORDER BY run_date");

/** A fresh evaluation straight from the rights gate, one result per side. */
function fresh(disc: StoredDisc, date: CalendarDate): GateResult[] {
  const request = toGateRequest(disc);
  if (request.kind === "disc") {
    const r = evaluateDisc(request.input, date);
    return [r.sideA, r.sideB];
  }
  return [evaluate(request.input, date)];
}

const serial = (d: CalendarDate): number => d.year * 10000 + d.month * 100 + d.day;

describe("P19 - Running the unlock twice equals running it once", () => {
  // Feature: catalog-api, Property 7: P19 - Running the unlock twice equals running it once
  // Requirement tags: R1.5
  // Validates: Requirements 11.2, 11.3, 11.4, 11.5, 11.6, 11.8
  it("gives the same tables after a second run, a fresh evaluation for locked sides, and no change to cleared sides", async () => {
    await fc.assert(
      fc.asyncProperty(storeState, usWideDate, usWideDate, async (state, d1, d2) => {
        const [importDate, later] = serial(d1) <= serial(d2) ? [d1, d2] : [d2, d1];
        await resetStorage(env.DB, env.AUDIO);
        await seedState(db, state, importDate);
        const seeded = new Map((await dumpResults()).map((r) => [String(r.side_id), r]));

        await runUnlock(db, later, quiet);
        const afterOnce = await dumpResults();
        const runsOnce = await dumpRuns();

        await runUnlock(db, later, quiet);
        expect(await dumpResults()).toEqual(afterOnce);
        expect(await dumpRuns()).toEqual(runsOnce);

        for (const disc of state.discs) {
          const gates = fresh(disc, later);
          disc.sides.forEach((side, i) => {
            const before = seeded.get(side.id)!;
            const after = afterOnce.find((r) => r.side_id === side.id)!;
            if (before.status === "cleared") {
              expect(after).toEqual(before);
            } else {
              expect(after).toEqual(resultColumns(side.id, gates[i]!, later));
            }
          });
        }
      }),
      { numRuns: 100 },
    );
  });
});
