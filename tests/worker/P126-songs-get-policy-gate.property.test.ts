// P126 - Property 5: GET /api/songs/<id> re-checks every Used_Record on every request and answers
// the byte-identical Refusal unless all of them are Cleared_Records.
// A song of cl-a-1 with two guests (cl-b-1, cl-d-1) is stored once. Each run then blocks some records
// through a stand-in Policy and withdraws others in D1 after storing, and sends GET or HEAD with or
// without a matching If-None-Match, on a fixed clock.
// **Validates: Requirements 7.2, 7.3, 7.4, 11.4**

import { env } from "cloudflare:workers";
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { defaultPadSettings, setPad } from "../../src/app/audio/padBank.js";
import { serializeProject } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import realPolicy from "../../src/catalog/policy.js";
import type { Policy } from "../../src/catalog/policy.js";
import { initialProject } from "../../src/app/lib/projectState.js";
import { call, expectRefusal, makeWorker } from "./harness.js";
import { seedShop } from "./shop.js";

const USED = ["cl-a-1", "cl-b-1", "cl-d-1"] as const;
const POST_HEADERS = { "content-type": "application/json", "CF-Connecting-IP": "203.0.113.9" };

function songProject(): ProjectFile {
  const p = initialProject("cl-a-1", 100);
  let bank = p.banks[0]!;
  USED.slice(1).forEach((guest, i) => {
    bank = setPad(bank, i, { slice: { lane: "voice", start: 1, end: 2, record: guest }, settings: defaultPadSettings(), label: "x" });
  });
  p.banks[0] = bank;
  p.guests = USED.slice(1).map((id) => ({ id, title: "t", artist: "a", stems: ["voice"] }));
  return p;
}

/** The real Policy, except that the record page of every id in `blocked` is refused. */
const standIn = (blocked: ReadonlySet<string>): Policy => ({
  ...realPolicy,
  decideRecordPage: (a) => (blocked.has(a.sideId) ? { allow: false, reason: "locked" } : realPolicy.decideRecordPage(a)),
});

let songId = "";

beforeAll(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM shared_songs"),
    env.DB.prepare("DELETE FROM song_rate_limits"),
    env.DB.prepare("DELETE FROM song_daily_counts"),
  ]);
  await seedShop();
  const res = await call(makeWorker(), "/api/songs", { method: "POST", headers: POST_HEADERS, body: serializeProject(songProject()) });
  expect(res.status).toBe(201);
  songId = ((await res.json()) as { id: string }).id;
});

const subsetArb = fc.subarray([...USED]);

describe("P126 GET /api/songs/<id> policy gate", () => {
  it("answers success iff every Used_Record is a Cleared_Record now, otherwise the byte-identical Refusal", async () => {
    await fc.assert(
      fc.asyncProperty(subsetArb, subsetArb, fc.boolean(), fc.constantFrom<"GET" | "HEAD">("GET", "HEAD"), async (blocked, withdrawn, matching, method) => {
        try {
          for (const id of withdrawn) await env.DB.prepare("UPDATE sides SET withdrawn = 1 WHERE id = ?").bind(id).run();
          const worker = makeWorker({ policy: standIn(new Set(blocked)) });
          const headers: Record<string, string> = matching ? { "if-none-match": `"${songId}"` } : {};
          const res = await call(worker, `/api/songs/${songId}`, { method, headers });
          const allCleared = blocked.length === 0 && withdrawn.length === 0;
          if (allCleared) {
            expect(res.status).toBe(matching ? 304 : 200);
            expect(res.headers.get("etag")).toBe(`"${songId}"`);
            if (!matching && method === "GET") expect(((await res.json()) as { id: string }).id).toBe(songId);
          } else {
            await expectRefusal(res, method);
          }
        } finally {
          await env.DB.prepare("UPDATE sides SET withdrawn = 0 WHERE id IN ('cl-a-1', 'cl-b-1', 'cl-d-1')").run();
        }
      }),
      { numRuns: 30 },
    );
  });
});
