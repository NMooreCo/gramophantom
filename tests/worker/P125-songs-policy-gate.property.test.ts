// P125 - Property 4 of song-sharing: POST /api/songs stores a song iff every Used_Record is a Cleared_Record.
// A stand-in Policy decides each record from a per-run table, and the clock is fixed (harness NOW).
// Otherwise the answer is the byte-identical Refusal and nothing is stored.
// **Validates: Requirements 2.5, 2.6, 2.7, 2.8, 11.3**

import { env } from "cloudflare:workers";
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { defaultPadSettings, setPad } from "../../src/app/audio/padBank.js";
import { serializeProject } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { initialProject } from "../../src/app/lib/projectState.js";
import realPolicy from "../../src/catalog/policy.js";
import type { Policy } from "../../src/catalog/policy.js";
import { call, expectRefusal, makeWorker } from "./harness.js";
import { seedShop } from "./shop.js";

/** What the stand-in Policy answers for a record's page. */
type Verdict = "cleared" | "arriving" | "refused";

// Real, seeded records, plus one id the catalog does not hold (always the Refusal).
const IDS = ["cl-a-1", "cl-b-1", "cl-d-1", "no-such-record"] as const;

let verdicts: Record<string, Verdict> = {};

const standIn: Policy = {
  ...realPolicy,
  decideRecordPage: (a) => {
    const v = verdicts[a.sideId] ?? "refused";
    if (v === "refused") return { allow: false, reason: "locked" };
    return { allow: true, value: { status: v, freeOn: a.date } };
  },
};

const worker = makeWorker({ policy: standIn });

function projectOf(host: string, guests: readonly string[]): ProjectFile {
  const p = initialProject(host, 100);
  let bank = p.banks[0]!;
  guests.forEach((g, i) => {
    const slice = { lane: "voice", start: 1, end: 2, record: g };
    bank = setPad(bank, i, { slice, settings: defaultPadSettings(), label: "x" });
  });
  p.banks[0] = bank;
  p.guests = guests.map((g) => ({ id: g, title: "t", artist: "a", stems: ["voice"] }));
  return p;
}

const count = async (table: string): Promise<number> =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n ?? -1;

async function cleanSongTables(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM shared_songs"),
    env.DB.prepare("DELETE FROM song_rate_limits"),
    env.DB.prepare("DELETE FROM song_daily_counts"),
  ]);
}

beforeAll(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await seedShop();
});

const verdictArb = fc.constantFrom<Verdict>("cleared", "cleared", "arriving", "refused");

describe("P125 POST /api/songs Policy gate (Property 4)", () => {
  it("stores a song iff every Used_Record (host and guests) is a Cleared_Record, else answers the Refusal and stores nothing", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...IDS),
        fc.uniqueArray(fc.constantFrom(...IDS), { maxLength: 3 }),
        fc.record({
          "cl-a-1": verdictArb,
          "cl-b-1": verdictArb,
          "cl-d-1": verdictArb,
          "no-such-record": verdictArb,
        }),
        async (host, guestPool, table) => {
          const guests = guestPool.filter((g) => g !== host);
          verdicts = table;
          await cleanSongTables();

          const used = [host, ...guests];
          const allCleared = used.every((id) => id !== "no-such-record" && table[id as keyof typeof table] === "cleared");

          const text = serializeProject(projectOf(host, guests));
          const res = await call(worker, "/api/songs", {
            method: "POST",
            headers: { "content-type": "application/json", "CF-Connecting-IP": "203.0.113.9" },
            body: text,
          });

          if (allCleared) {
            expect(res.status).toBe(201);
            const { id } = (await res.json()) as { id: string };
            expect(id).toMatch(/^[A-Za-z0-9_-]{16}$/);
            expect(await count("shared_songs")).toBe(1);
          } else {
            await expectRefusal(res);
            expect(await count("shared_songs")).toBe(0);
            expect(await count("song_daily_counts")).toBe(0);
          }
        },
      ),
      { numRuns: 40 },
    );
    await cleanSongTables();
  }, 120_000);
});
