import { env } from "cloudflare:workers";
import * as fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import { toGateRequest } from "../../src/catalog/gate-input.js";
import type { StoredDisc } from "../../src/catalog/types.js";
import { evaluate, evaluateDisc, usWideDate as usWideDateOf } from "../../src/rights/index.js";
import type { CalendarDate, GateResult } from "../../src/rights/index.js";
import { d1SqlPort } from "../../src/worker/d1-store.js";
import { createWorker } from "../../src/worker/index.js";
import { storeState, usWideDate } from "./generators.js";
import { resetStorage, seedState } from "./helpers.js";
import { expectRefusal } from "../worker/harness.js";

const db = d1SqlPort(env.DB);

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
});

/** A fresh evaluation straight from the rights gate, one result per side. */
function fresh(disc: StoredDisc, date: CalendarDate): GateResult[] {
  const request = toGateRequest(disc);
  if (request.kind === "disc") {
    const r = evaluateDisc(request.input, date);
    return [r.sideA, r.sideB];
  }
  return [evaluate(request.input, date)];
}

const BODY = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

/** Stems for a side: voice published in both formats, original published as mp3, band withheld in both. */
async function seedStems(sideId: string): Promise<void> {
  const rows: [string, string, string][] = [
    ["voice", "mp3", "published"],
    ["voice", "wav", "published"],
    ["original", "mp3", "published"],
    ["band", "mp3", "withheld"],
    ["band", "wav", "withheld"],
  ];
  for (const [kind, format, status] of rows) {
    const key = `${sideId}/${kind}.${format}`;
    await db.run(
      "INSERT INTO stems (side_id, kind, format, r2_key, bytes, sha256, source_url, model, model_version, settings_json, quality_json, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sideId, kind, format, key, BODY.length, "a".repeat(64), "https://example.org/s", "m", "1", "{}", "{}", status],
    );
    await env.AUDIO.put(key, BODY);
  }
}

const KINDS = ["original", "voice", "band", "instrument-banjo"] as const;
const FORMATS = [null, "mp3", "wav"] as const;

describe("P12 - Locked, hidden, pending and withdrawn records are refused", () => {
  // Feature: catalog-api, Property 4: P12 - Locked, hidden, pending and withdrawn records are refused
  // Requirement tags: R5.2, R5.4
  // Validates: Requirements 9.1, 9.2, 9.3, 9.10, 9.13, 9.18, 10.9, 10.10
  it(
    "answers every audio and provenance request for such a record, or an unknown id, with the single Refusal",
    async () => {
      let openSides = 0;
      let closedSides = 0;
      await fc.assert(
        fc.asyncProperty(storeState, usWideDate, async (state, generated) => {
          await resetStorage(env.DB, env.AUDIO);
          const now = Date.UTC(generated.year, generated.month - 1, generated.day, 12, 0, 0);
          const date = usWideDateOf(now);
          await seedState(db, state, date);
          const worker = createWorker({ now: () => now, log: () => {} });
          const get = (path: string, init?: RequestInit) => worker.fetch(new Request(`https://shop.test${path}`, init), env);

          let servable = 0;
          for (const disc of state.discs) {
            const gates = fresh(disc, date);
            for (const [i, side] of disc.sides.entries()) {
              await seedStems(side.id);
              // The oracle comes from the generator's label and the rights gate, not from the Policy.
              const label = state.labels[side.id]!;
              const open = label.visible && gates[i]!.status === "cleared";

              if (open) {
                servable++;
                // Positive controls, so a Worker that refuses everything cannot pass.
                const ok = await get(`/audio/${side.id}/voice?format=mp3`);
                expect(ok.status).toBe(200);
                await ok.arrayBuffer();
                expect((await get(`/api/records/${side.id}/provenance?us=confirmed`)).status).toBe(200);
                expect((await get(`/api/records/${side.id}/provenance`)).status).toBe(400);
                // A withheld stem and a missing stem are refused even for an open record.
                for (const path of [`/audio/${side.id}/band?format=mp3`, `/audio/${side.id}/band?format=wav`, `/audio/${side.id}/instrument-banjo`]) {
                  await expectRefusal(await get(path));
                  await expectRefusal(await get(path, { method: "HEAD" }), "HEAD");
                }
                continue;
              }

              for (const kind of KINDS) {
                for (const format of FORMATS) {
                  const path = `/audio/${side.id}/${kind}${format === null ? "" : `?format=${format}`}`;
                  await expectRefusal(await get(path));
                  await expectRefusal(await get(path, { headers: { range: "bytes=0-3" } }));
                  await expectRefusal(await get(path, { method: "HEAD" }), "HEAD");
                  await expectRefusal(await get(path, { method: "HEAD", headers: { range: "bytes=0-3" } }), "HEAD");
                }
              }
              for (const query of ["", "?us=confirmed"]) {
                for (const headers of [{} as Record<string, string>, { accept: "application/json" }]) {
                  await expectRefusal(await get(`/api/records/${side.id}/provenance${query}`, { headers }));
                }
              }
            }
          }

          // An unknown id is the same Refusal.
          for (const path of ["/audio/no-such-side/voice", "/audio/no-such-side/voice?format=wav", "/api/records/no-such-side/provenance?us=confirmed", "/api/records/no-such-side/provenance"]) {
            await expectRefusal(await get(path));
          }
          openSides += servable;
          closedSides += state.discs.reduce((n, d) => n + d.sides.length, 0) - servable;
        }),
        { numRuns: 100 },
      );
      // Neither half of the property was vacuous.
      expect(openSides).toBeGreaterThan(0);
      expect(closedSides).toBeGreaterThan(0);
    },
    280_000,
  );
});
