import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { importCatalog } from "../../src/catalog/importer.js";
import policy from "../../src/catalog/policy.js";
import type { SqlPort } from "../../src/catalog/ports.js";
import { d1SqlPort } from "../../src/worker/d1-store.js";
import { runUnlock, scheduledUnlock } from "../../src/worker/cron/unlock.js";
import type { CalendarDate } from "../../src/rights/index.js";
import { TODAY, makeDisc, makeFile, makeSide } from "./builders.js";
import { resetStorage } from "./helpers.js";

const db = d1SqlPort(env.DB);
const NEW_YEAR: CalendarDate = { year: 2027, month: 1, day: 1 };
const quiet = () => ({ policy, log: () => {} });
const arriving = { issueYear: { value: 1926, confidence: "high" as const } };

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  const file = makeFile([
    makeDisc("a", [makeSide("a-1")]), // already cleared
    makeDisc("b", [makeSide("b-1")], arriving), // arrives on 2027-01-01
    makeDisc("c", [makeSide("c-1", { content: { rating: "pending", note: null } })], arriving), // hidden
    makeDisc("d", [makeSide("d-1")], arriving), // withdrawn
    makeDisc("e", [makeSide("e-1"), makeSide("e-2", { song: { ...makeSide("x").song, rightsYear: { value: 1940, confidence: "high" } } })], arriving),
    makeDisc("f", [makeSide("f-1")], { issueYear: null }), // never known
  ]);
  await importCatalog(db, file, new Map(), TODAY, { withdrawMissing: false });
  await db.run("UPDATE sides SET withdrawn = 1 WHERE id = 'd-1'");
});

const results = () => db.all("SELECT * FROM gate_results ORDER BY side_id");
const byId = async () => new Map((await results()).map((r) => [String(r.side_id), r]));

describe("runUnlock", () => {
  it("updates locked sides when their date arrives, and leaves cleared sides alone", async () => {
    const before = await byId();
    const summary = await runUnlock(db, NEW_YEAR, quiet());
    const after = await byId();

    expect(after.get("a-1")).toEqual(before.get("a-1"));
    for (const id of ["b-1", "c-1", "d-1", "e-1"]) {
      expect(after.get(id)).toMatchObject({ status: "cleared", lock_reason: null, evaluated_on: "2027-01-01" });
    }
    expect(after.get("f-1")).toMatchObject({ status: "locked", lock_reason: "missing", evaluated_on: "2027-01-01" });
    expect(summary).toMatchObject({ evaluated: 6, becameCleared: 4, stayedLocked: 2, failed: [] });
  });

  it("keeps a two-sided disc's shared facts on both sides", async () => {
    await runUnlock(db, NEW_YEAR, quiet());
    const after = await byId();
    expect(after.get("e-1")).toMatchObject({ status: "cleared", recording_free_on: "2027-01-01" });
    expect(after.get("e-2")).toMatchObject({
      status: "locked",
      lock_reason: "song-term-running",
      recording_free_on: "2027-01-01",
      song_free_on: "2036-01-01",
      free_on: "2036-01-01",
    });
  });

  it("re-evaluates hidden and withdrawn locked sides too", async () => {
    await runUnlock(db, NEW_YEAR, quiet());
    const after = await byId();
    expect(after.get("c-1")!.status).toBe("cleared");
    expect(after.get("d-1")!.status).toBe("cleared");
    // Their visibility is unchanged: the job never touches ratings or withdrawn flags.
    const sides = await db.all("SELECT id, rating, withdrawn FROM sides WHERE id IN ('c-1', 'd-1') ORDER BY id");
    expect(sides).toEqual([
      { id: "c-1", rating: "pending", withdrawn: 0 },
      { id: "d-1", rating: "none", withdrawn: 1 },
    ]);
  });

  it("logs the run's counts", async () => {
    await runUnlock(db, NEW_YEAR, quiet());
    expect(await db.all("SELECT * FROM unlock_runs")).toEqual([
      { run_date: "2027-01-01", evaluated: 6, became_cleared: 4, stayed_locked: 2, failed: 0, failed_sides_json: "[]" },
    ]);
  });

  it("changes nothing on a second run for the same date", async () => {
    await runUnlock(db, NEW_YEAR, quiet());
    const rows = await results();
    const runs = await db.all("SELECT * FROM unlock_runs");
    const second = await runUnlock(db, NEW_YEAR, quiet());
    expect(second).toMatchObject({ evaluated: 0, becameCleared: 0, stayedLocked: 0, failed: [] });
    expect(await results()).toEqual(rows);
    expect(await db.all("SELECT * FROM unlock_runs")).toEqual(runs);
  });

  it("leaves a failed disc unchanged, updates the others, and finishes the failed disc on the next run", async () => {
    const failing: SqlPort = {
      ...db,
      async batch(statements) {
        if (statements.some((s) => s.params.includes("b-1"))) throw new Error("injected D1 failure");
        await db.batch(statements);
      },
    };
    const logged: string[] = [];
    const before = await byId();

    const first = await runUnlock(failing, NEW_YEAR, { policy, log: (l) => logged.push(l) });
    const after = await byId();
    expect(after.get("b-1")).toEqual(before.get("b-1"));
    expect(after.get("c-1")).toMatchObject({ status: "cleared", evaluated_on: "2027-01-01" });
    expect(first.failed).toEqual(["b-1"]);
    expect(logged.map((l) => JSON.parse(l))).toEqual([
      { event: "unlock-failure", category: "evaluation-or-write-failed", id: "b-1" },
    ]);
    expect((await db.all("SELECT * FROM unlock_runs"))[0]).toMatchObject({ evaluated: 5, failed: 1, failed_sides_json: '["b-1"]' });

    const second = await runUnlock(db, NEW_YEAR, quiet());
    expect(second.evaluated).toBe(1);
    expect((await byId()).get("b-1")).toMatchObject({ status: "cleared", evaluated_on: "2027-01-01" });
    expect((await db.all("SELECT * FROM unlock_runs"))[0]).toMatchObject({ evaluated: 6, failed: 0, failed_sides_json: "[]" });
  });

  it("counts a disc that does not decode as failed and leaves it alone", async () => {
    // Break one row in a way the decoder rejects but the table's CHECK constraints allow.
    await db.run("UPDATE discs SET issue_evidence_json = 'not json' WHERE id = 'b'");
    const summary = await runUnlock(db, NEW_YEAR, quiet());
    expect(summary.failed).toEqual(["b-1"]);
    expect((await byId()).get("b-1")).toMatchObject({ status: "locked", evaluated_on: "2026-11-20" });
  });
});

describe("scheduledUnlock", () => {
  it("evaluates the date of the nominal 12:00 UTC time, even for a late run", async () => {
    const summary = await scheduledUnlock({ scheduledTime: Date.UTC(2027, 0, 1, 12, 0, 40) }, env, quiet());
    expect(summary?.date).toEqual(NEW_YEAR);
    expect((await byId()).get("b-1")).toMatchObject({ status: "cleared" });
  });

  it("does nothing for a clock it cannot read", async () => {
    const before = await results();
    expect(await scheduledUnlock({ scheduledTime: Number.NaN }, env, quiet())).toBeNull();
    expect(await results()).toEqual(before);
  });
});
