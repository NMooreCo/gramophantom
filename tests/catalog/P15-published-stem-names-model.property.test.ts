import { env } from "cloudflare:workers";
import * as fc from "fast-check";
import { beforeEach, describe, it, expect } from "vitest";
import { publish } from "../../src/catalog/publisher.js";
import { d1SqlPort, r2ObjectPort } from "../../src/worker/d1-store.js";
import { manifestFile, storeState, usWideDate } from "./generators.js";
import { buildPublishRun, resetStorage, seedState } from "./helpers.js";

const db = d1SqlPort(env.DB);
const bucket = r2ObjectPort(env.AUDIO);

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
});

describe("P15 - A published stem names its model, version and settings", () => {
  // Feature: catalog-api, Property 5: P15 - A published stem names its model, version and settings
  // Requirement tags: R3.5
  // Validates: Requirements 3.3, 6.7, 6.8
  it("stores model, version, settings and quality as given, and refuses a published file without a model or version", async () => {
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

          for (const { key, file } of run.files) {
            const row = rows.find((r) => r.r2_key === key);
            const blank = (x: string | null) => x === null || x.trim() === "";
            if (file.status === "published" && (blank(file.model) || blank(file.version))) {
              expect(accepted.has(key)).toBe(false);
              expect(row).toBeUndefined();
              continue;
            }
            if (!accepted.has(key)) {
              expect(row).toBeUndefined();
              continue;
            }
            expect(row).toBeDefined();
            if (file.status === "published") {
              expect(typeof row!.model).toBe("string");
              expect((row!.model as string).trim()).not.toBe("");
              expect(row!.model).toBe(file.model);
              expect((row!.model_version as string).trim()).not.toBe("");
              expect(row!.model_version).toBe(file.version);
            }
            expect(JSON.parse(row!.settings_json as string)).toEqual(file.settings);
            expect(row!.quality_json === null ? null : JSON.parse(row!.quality_json as string)).toEqual(file.quality);
          }

          // No published row anywhere lacks a model or version.
          const bad = await db.all(
            "SELECT r2_key FROM stems WHERE status = 'published' AND (model IS NULL OR trim(model) = '' OR model_version IS NULL OR trim(model_version) = '')",
          );
          expect(bad).toEqual([]);
        },
      ),
      { numRuns: 100 },
    );
  });
});
