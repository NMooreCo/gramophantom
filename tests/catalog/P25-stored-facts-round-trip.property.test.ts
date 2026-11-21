import { env } from "cloudflare:workers";
import * as fc from "fast-check";
import { beforeEach, describe, it, expect } from "vitest";
import { decodeDisc } from "../../src/catalog/d1-mapping.js";
import { importCatalog } from "../../src/catalog/importer.js";
import policy from "../../src/catalog/policy.js";
import type { CatalogDisc } from "../../src/catalog/types.js";
import { evaluate, evaluateDisc } from "../../src/rights/index.js";
import type { GateResult, SongInput } from "../../src/rights/index.js";
import { d1SqlPort } from "../../src/worker/d1-store.js";
import { catalogFile, catalogToStored, usWideDate } from "./generators.js";
import { resetStorage } from "./helpers.js";

const db = d1SqlPort(env.DB);

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
});

/** The gate called straight on the file's facts, without going through the stored form or gate-input.ts. */
function directGates(disc: CatalogDisc, date: Parameters<typeof evaluate>[1]): GateResult[] {
  const song = (s: CatalogDisc["sides"][number]): SongInput => ({
    rightsYear: s.song.rightsYear,
    isTraditional: s.song.isTraditional,
    versionRegistration: s.song.versionRegistration,
  });
  const [a, b] = disc.sides;
  if (b !== undefined) {
    const result = evaluateDisc(
      {
        issueYear: disc.issueYear,
        catalogNumber: disc.catalogNumber,
        isUSIssue: disc.isUSIssue,
        sideA: { song: song(a), sourceUrl: a.sourceUrl },
        sideB: { song: song(b), sourceUrl: b.sourceUrl },
      },
      date,
    );
    return [result.sideA, result.sideB];
  }
  return [
    evaluate(
      {
        recording: {
          issueYear: disc.issueYear,
          catalogNumber: disc.catalogNumber,
          isUSIssue: disc.isUSIssue,
          sourceUrl: a.sourceUrl,
        },
        song: song(a),
      },
      date,
    ),
  ];
}

describe("P25 - Stored gate facts round-trip exactly", () => {
  // Feature: catalog-api, Property 8: P25 - Stored gate facts round-trip exactly
  // Requirement tags: R1.1
  // Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.16, 3.2
  it("reads back the file's facts and gives the same gate result for any date", async () => {
    await fc.assert(
      fc.asyncProperty(catalogFile(), usWideDate, usWideDate, async (file, importDate, askDate) => {
        await resetStorage(env.DB, env.AUDIO);
        await importCatalog(db, file, new Map(), importDate, { withdrawMissing: false });

        const discRows = await db.all("SELECT * FROM discs ORDER BY id");
        const sideRows = await db.all("SELECT * FROM sides ORDER BY disc_id, position");
        expect(discRows.length).toBe(file.discs.length);

        for (const disc of file.discs) {
          const row = discRows.find((r) => r.id === disc.id);
          expect(row).toBeDefined();
          const decoded = decodeDisc(
            row!,
            sideRows.filter((r) => r.disc_id === disc.id),
          );
          expect(decoded.ok).toBe(true);
          if (!decoded.ok) return;
          // The generator builds some objects with a null prototype; a JSON round trip gives plain objects.
          const expected: unknown = JSON.parse(JSON.stringify(catalogToStored(disc)));
          expect(decoded.value).toStrictEqual(expected);

          const assessed = policy.assessDisc(decoded, askDate).sides.map((s) => s.gate);
          expect(assessed).toStrictEqual(directGates(disc, askDate));
        }
      }),
      { numRuns: 100 },
    );
  });
});
