import { env } from "cloudflare:workers";
import * as fc from "fast-check";
import { beforeEach, describe, it, expect } from "vitest";
import { importCatalog } from "../../src/catalog/importer.js";
import { d1SqlPort } from "../../src/worker/d1-store.js";
import { catalogFile, usWideDate } from "./generators.js";
import { resetStorage } from "./helpers.js";

const db = d1SqlPort(env.DB);

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
});

async function dump() {
  return {
    discs: await db.all("SELECT * FROM discs ORDER BY id"),
    sides: await db.all("SELECT * FROM sides ORDER BY id"),
    results: await db.all("SELECT * FROM gate_results ORDER BY side_id"),
  };
}

describe("P18 - Importing a catalog twice equals importing it once", () => {
  // Feature: catalog-api, Property 6: P18 - Importing a catalog twice equals importing it once
  // Requirement tags: R1.1
  // Validates: Requirements 2.6, 2.7
  it("leaves every table the same and reports every side unchanged", async () => {
    await fc.assert(
      fc.asyncProperty(catalogFile(), usWideDate, async (file, date) => {
        await resetStorage(env.DB, env.AUDIO);
        const first = await importCatalog(db, file, new Map(), date, { withdrawMissing: false });
        const afterFirst = await dump();

        const second = await importCatalog(db, file, new Map(), date, { withdrawMissing: false });
        const afterSecond = await dump();

        expect(afterSecond).toEqual(afterFirst);
        const sideCount = file.discs.reduce((n, d) => n + d.sides.length, 0);
        expect(first.counts.inserted).toBe(sideCount);
        expect(second.counts).toMatchObject({ inserted: 0, updated: 0, unchanged: sideCount, withdrawn: 0 });
        expect(afterSecond.sides.length).toBe(sideCount);
      }),
      { numRuns: 100 },
    );
  });
});
