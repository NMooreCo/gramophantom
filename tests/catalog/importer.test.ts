import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { Policy } from "../../src/catalog/policy.js";
import policy from "../../src/catalog/policy.js";
import { importCatalog } from "../../src/catalog/importer.js";
import { d1SqlPort } from "../../src/worker/d1-store.js";
import type { Bio } from "../../src/catalog/bios.js";
import { TODAY, makeDisc, makeFile, makeSide } from "./builders.js";
import { resetStorage } from "./helpers.js";

const db = d1SqlPort(env.DB);
const noBios = new Map<string, Bio>();
const opts = { withdrawMissing: false };

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
});

const sideRows = () => db.all("SELECT * FROM sides ORDER BY id");

describe("importCatalog", () => {
  const twoDiscs = () =>
    makeFile([
      makeDisc("d1", [makeSide("d1-a"), makeSide("d1-b")]),
      makeDisc("d2", [makeSide("d2-a")], { issueYear: { value: 1926, confidence: "high" } }),
    ]);

  it("counts inserted, then unchanged, then updated sides", async () => {
    const first = await importCatalog(db, twoDiscs(), noBios, TODAY, opts);
    expect(first.counts).toMatchObject({ inserted: 3, updated: 0, unchanged: 0, withdrawn: 0, cleared: 2, locked: 1 });

    const second = await importCatalog(db, twoDiscs(), noBios, TODAY, opts);
    expect(second.counts).toMatchObject({ inserted: 0, updated: 0, unchanged: 3 });

    const changed = twoDiscs();
    changed.discs[1]!.sides[0].title = "A new title";
    const third = await importCatalog(db, changed, noBios, TODAY, opts);
    expect(third.counts).toMatchObject({ inserted: 0, updated: 1, unchanged: 2 });
  });

  it("evaluates a two-sided disc with the disc's shared facts and a one-sided disc on its own", async () => {
    await importCatalog(db, twoDiscs(), noBios, TODAY, opts);
    const results = await db.all("SELECT side_id, status, lock_reason, free_on FROM gate_results ORDER BY side_id");
    expect(results).toEqual([
      { side_id: "d1-a", status: "cleared", lock_reason: null, free_on: "2026-01-01" },
      { side_id: "d1-b", status: "cleared", lock_reason: null, free_on: "2026-01-01" },
      { side_id: "d2-a", status: "locked", lock_reason: "recording-term-running", free_on: "2027-01-01" },
    ]);
  });

  it("blocks the import and writes nothing when sides would be withdrawn without the flag", async () => {
    await importCatalog(db, twoDiscs(), noBios, TODAY, opts);
    const before = await sideRows();

    const smaller = makeFile([makeDisc("d1", [makeSide("d1-a", { title: "Changed" }), makeSide("d1-b")])]);
    const plan = await importCatalog(db, smaller, noBios, TODAY, opts);
    expect(plan.blocked).toEqual({ wouldWithdraw: ["d2-a"] });
    expect(plan.groups).toEqual([]);
    expect(await sideRows()).toEqual(before);
  });

  it("withdraws missing sides with the flag, and a returning side clears the state", async () => {
    await importCatalog(db, twoDiscs(), noBios, TODAY, opts);
    const smaller = makeFile([makeDisc("d1", [makeSide("d1-a"), makeSide("d1-b")])]);

    const plan = await importCatalog(db, smaller, noBios, TODAY, { withdrawMissing: true });
    expect(plan.blocked).toBeNull();
    expect(plan.counts.withdrawn).toBe(1);
    let rows = await db.all("SELECT id, withdrawn FROM sides ORDER BY id");
    expect(rows).toEqual([
      { id: "d1-a", withdrawn: 0 },
      { id: "d1-b", withdrawn: 0 },
      { id: "d2-a", withdrawn: 1 },
    ]);

    // A second run does not count the already-withdrawn side again.
    const again = await importCatalog(db, smaller, noBios, TODAY, opts);
    expect(again.blocked).toBeNull();

    // The side comes back.
    const back = await importCatalog(db, twoDiscs(), noBios, TODAY, opts);
    expect(back.counts.updated).toBe(1);
    rows = await db.all("SELECT id, withdrawn FROM sides ORDER BY id");
    expect(rows.map((r) => r.withdrawn)).toEqual([0, 0, 0]);
  });

  it("stores an approved bio and stores none otherwise", async () => {
    const bios = new Map<string, Bio>([["d1-a", { text: "Led a band.", sources: ["https://example.org/a"] }]]);
    await importCatalog(db, twoDiscs(), bios, TODAY, opts);
    const rows = await db.all("SELECT id, bio_text, bio_sources_json FROM sides ORDER BY id");
    expect(rows[0]).toEqual({ id: "d1-a", bio_text: "Led a band.", bio_sources_json: '["https://example.org/a"]' });
    expect(rows[1]).toEqual({ id: "d1-b", bio_text: null, bio_sources_json: null });

    // Importing again without the bio removes it: the files are the authority.
    await importCatalog(db, twoDiscs(), noBios, TODAY, opts);
    const after = await db.all("SELECT bio_text FROM sides WHERE id = 'd1-a'");
    expect(after).toEqual([{ bio_text: null }]);
  });

  it("takes the rating only from the file", async () => {
    const file = makeFile([makeDisc("d1", [makeSide("d1-a", { content: { rating: "pending", note: null } })])]);
    await importCatalog(db, file, noBios, TODAY, opts);
    expect((await sideRows())[0]!.rating).toBe("pending");

    // Whatever D1 holds, the next import writes the file's rating back.
    await db.run("UPDATE sides SET rating = 'serious' WHERE id = 'd1-a'");
    await importCatalog(db, file, noBios, TODAY, opts);
    expect((await sideRows())[0]!.rating).toBe("pending");
  });

  it("writes `rating` only in importer.ts", () => {
    const sources = import.meta.glob<string>("../../src/**/*.ts", { query: "?raw", import: "default", eager: true });
    const files = Object.entries(sources);
    expect(files.length).toBeGreaterThan(5);
    const writes = [
      /UPDATE\s+sides\s+SET[\s\S]{0,400}?\brating\b/i,
      /INSERT\s+(OR\s+\w+\s+)?INTO\s+sides/i,
      /\brating\s*=\s*(excluded\.|\?)/i,
    ];
    const offenders = files
      .filter(([path]) => !path.endsWith("/catalog/importer.ts"))
      .filter(([, text]) => writes.some((re) => re.test(text)))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it("takes the counts from policy.assessDisc", async () => {
    const calls: string[] = [];
    const spy: Policy = {
      ...policy,
      assessDisc(disc, date) {
        if (disc.ok) calls.push(disc.value.id);
        return policy.assessDisc(disc, date);
      },
    };
    await importCatalog(db, twoDiscs(), noBios, TODAY, opts, { policy: spy });
    expect(calls).toEqual(["d1", "d2"]);
  });

  it("splits a large disc into several groups, each under 20,000 characters, in order", async () => {
    const quote = "x".repeat(5000);
    const evidence = (n: number) => Array.from({ length: n }, (_, i) => ({ url: `https://e.org/${i}`, quote, kind: "ad" }));
    const file = makeFile([
      makeDisc("d1", [makeSide("d1-a", { songEvidence: evidence(2) }), makeSide("d1-b", { songEvidence: evidence(2) })], {
        issueEvidence: evidence(2),
      }),
    ]);
    const plan = await importCatalog(db, file, noBios, TODAY, opts);
    expect(plan.groups.length).toBeGreaterThan(1);
    for (const group of plan.groups) {
      const size = group.reduce((n, s) => n + s.sql.length + JSON.stringify(s.params).length, 0);
      expect(size).toBeLessThanOrEqual(20_000);
    }
    expect((await sideRows()).length).toBe(2);
  });
});
