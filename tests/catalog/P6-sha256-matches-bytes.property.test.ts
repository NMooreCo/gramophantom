import { env } from "cloudflare:workers";
import * as fc from "fast-check";
import { beforeEach, describe, it, expect } from "vitest";
import { publish, sha256Hex } from "../../src/catalog/publisher.js";
import { d1SqlPort, r2ObjectPort } from "../../src/worker/d1-store.js";
import { manifestFile, storeState, usWideDate } from "./generators.js";
import { buildPublishRun, dumpStorage, resetStorage, seedState } from "./helpers.js";

const db = d1SqlPort(env.DB);
const bucket = r2ObjectPort(env.AUDIO);

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
});

describe("P6 - The stored SHA-256 matches the file bytes", () => {
  // Feature: catalog-api, Property 1: P6 - The stored SHA-256 matches the file bytes
  // Requirement tags: R2.1
  // Validates: Requirements 6.3, 6.4, 6.5, 6.15
  it("stores the file's own hash and bytes, refuses a wrong claim, and a second run changes nothing", async () => {
    await fc.assert(
      fc.asyncProperty(
        storeState,
        fc.array(manifestFile, { minLength: 1, maxLength: 6 }),
        usWideDate,
        async (state, cases, date) => {
          await resetStorage(env.DB, env.AUDIO);
          await seedState(db, state, date);
          const run = await buildPublishRun(state, cases);

          const report = await publish(run.manifest, run.io, db, bucket, date);
          const accepted = new Set(report.accepted);

          const rows = await db.all("SELECT * FROM stems");
          const objects = (await env.AUDIO.list()).objects;
          expect(rows.length).toBe(accepted.size);
          expect(objects.length).toBe(accepted.size);

          for (const { key, file, corrupt } of run.files) {
            const original = run.bytes.get(key)!;
            if (corrupt !== "none") {
              // A wrong hash or byte count is refused, and nothing for it reaches D1 or R2.
              expect(accepted.has(key)).toBe(false);
              expect(rows.some((r) => r.r2_key === key)).toBe(false);
              expect(await env.AUDIO.head(key)).toBeNull();
              continue;
            }
            if (!accepted.has(key)) continue;
            const row = rows.find((r) => r.r2_key === key)!;
            const stored = new Uint8Array(await (await env.AUDIO.get(key))!.arrayBuffer());
            expect(stored).toEqual(original);
            expect(row.sha256).toBe(await sha256Hex(original));
            expect(row.sha256).toBe(await sha256Hex(stored));
            expect(row.sha256).toBe(file.sha256);
            expect(row.bytes).toBe(original.length);
          }

          const before = await dumpStorage(db, env.AUDIO);
          const again = await publish(run.manifest, run.io, db, bucket, date);
          expect(again).toEqual(report);
          expect(await dumpStorage(db, env.AUDIO)).toEqual(before);
        },
      ),
      { numRuns: 100 },
    );
    // 100 runs of real D1 and R2 work take about 5 s alone and longer under load, so the default 5 s is too tight.
  }, 30_000);
});
