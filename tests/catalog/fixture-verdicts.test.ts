// Fixture cross-check. The launch catalog goes through the real importer into local D1 for two
// dates, and every side's verdict is compared with tests/catalog/fixtures/expected-verdicts.json.
//
// The fixture and the launch catalog are imported as JSON and never opened for writing. There is
// no update mode and no snapshot. A difference fails the test and prints in full.
//
// Decision (owner, 2026-11-21): a song marked traditional only at medium confidence, with no rights
// year, locks as "missing" (the gate checks the missing year first). The fixture was corrected.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import launchCatalog from "../../data/catalog/launch-catalog.json";
import { calendarToText } from "../../src/catalog/d1-mapping.js";
import { importCatalog } from "../../src/catalog/importer.js";
import policy from "../../src/catalog/policy.js";
import { loadDiscs, loadResults } from "../../src/catalog/store.js";
import { validateCatalogFile } from "../../src/catalog/validator.js";
import { usWideDate } from "../../src/rights/index.js";
import { d1SqlPort } from "../../src/worker/d1-store.js";
import expected from "./fixtures/expected-verdicts.json";
import { resetStorage } from "./helpers.js";

const db = d1SqlPort(env.DB);

interface Verdict {
  status: string;
  lockReason: string | null;
  freeOn: string | null;
  shop: string;
}

interface Difference {
  side: string;
  date: string;
  field: string;
  expected: unknown;
  actual: unknown;
}

const DATES = [
  { text: "2026-11-14", date: { year: 2026, month: 11, day: 14 } },
  { text: "2027-01-01", date: { year: 2027, month: 1, day: 1 } },
] as const;

const fixture = expected as unknown as Record<string, Record<string, Verdict>>;

async function actualVerdicts(date: { year: number; month: number; day: number }): Promise<Map<string, Verdict>> {
  const validation = validateCatalogFile(launchCatalog);
  if (!validation.ok) throw new Error(`launch catalog is invalid: ${JSON.stringify(validation.errors)}`);
  await importCatalog(db, validation.file, new Map(), date, { withdrawMissing: false });

  const discs = await loadDiscs(db);
  const results = await loadResults(db);
  const out = new Map<string, Verdict>();
  for (const disc of discs) {
    if (!disc.ok) throw new Error(`disc ${disc.id} did not decode`);
    const assessment = policy.assessDisc(disc, date);
    for (const side of disc.value.sides) {
      const stored = results.get(side.id);
      const a = assessment.sides.find((s) => s.sideId === side.id);
      if (stored === undefined || a === undefined) throw new Error(`no result for ${side.id}`);
      const lockReason = stored.lockReason ?? null;
      let shop: string;
      if (side.rating === "pending") shop = "pending review";
      else if (side.rating === "serious") shop = "hidden";
      else if (a.listing.allow) {
        shop = a.listing.value.status === "cleared" ? "in the shop" : `arriving ${calendarToText(a.listing.value.freeOn)}`;
      } else {
        shop = `not listed (${lockReason})`;
      }
      out.set(side.id, {
        status: stored.status,
        lockReason,
        freeOn: stored.freeOn === undefined ? null : calendarToText(stored.freeOn),
        shop,
      });
    }
  }
  return out;
}

/** The fixture writes a plain "not listed"; a reason in brackets, if present, is checked against the lock reason. */
function expectedShop(shop: string, lockReason: string | null): string {
  return shop === "not listed" ? `not listed (${lockReason})` : shop;
}

describe("launch catalog against the expected verdicts fixture", () => {
  beforeEach(async () => {
    await resetStorage(env.DB, env.AUDIO);
  });

  it("uses the US-wide date at the January 1 boundary", () => {
    expect(usWideDate(Date.UTC(2027, 0, 1, 12))).toEqual({ year: 2027, month: 1, day: 1 });
    expect(usWideDate(Date.UTC(2027, 0, 1, 11, 59))).toEqual({ year: 2026, month: 12, day: 31 });
  });

  it("matches the fixture for every side on both dates", async () => {
    const differences: Difference[] = [];
    for (const { text, date } of DATES) {
      await resetStorage(env.DB, env.AUDIO);
      const actual = await actualVerdicts(date);
      for (const side of Object.keys(fixture)) {
        const want = fixture[side]?.[text];
        const got = actual.get(side);
        if (want === undefined) {
          differences.push({ side, date: text, field: "fixture", expected: "no entry for this date", actual: got ?? null });
          continue;
        }
        if (got === undefined) {
          differences.push({ side, date: text, field: "side", expected: "in the launch catalog", actual: "missing" });
          continue;
        }
        const wantShop = expectedShop(want.shop, want.lockReason);
        const pairs: [string, unknown, unknown][] = [
          ["status", want.status, got.status],
          ["lockReason", want.lockReason, got.lockReason],
          ["freeOn", want.freeOn, got.freeOn],
          ["shop", wantShop, got.shop],
        ];
        for (const [field, e, a] of pairs) {
          if (e !== a) differences.push({ side, date: text, field, expected: e, actual: a });
        }
      }
      for (const side of actual.keys()) {
        if (fixture[side] === undefined) {
          differences.push({ side, date: text, field: "side", expected: "missing from the fixture", actual: actual.get(side) });
        }
      }
    }

    if (differences.length > 0) {
      console.log(
        "Both the rights rules and the fixture can be wrong. The owner decides which reading is right; this test changes neither.",
      );
      console.table(differences);
    }
    expect(differences).toEqual([]);
  });
});
