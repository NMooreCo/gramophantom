// song-sharing task 4.5: starter-built and take-built songs are accepted by the Worker.
// Validates: Requirements 11.6.
// Runs in workerd (tests/app runs in node), reusing the builders in tests/app/audio/starterSongs.ts. The shop's
// cleared records stand in for the Policy: cl-a-1 is the host and cl-b-1 the guest.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { parseProjectText, serializeProject } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { canonicalizeSharedProject } from "../../src/app/audio/sharedProject.js";
import { RECORDS, build } from "../app/audio/starterSongs.js";
import { call, makeWorker } from "./harness.js";
import { seedShop } from "./shop.js";

const worker = makeWorker();
const HOST = "cl-a-1";
const GUEST = "cl-b-1";
const CATALOG_GUEST = { title: "Beta Stomp", artist: "Beta Orchestra" };

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM shared_songs"),
    env.DB.prepare("DELETE FROM song_rate_limits"),
    env.DB.prepare("DELETE FROM song_daily_counts"),
  ]);
  await seedShop();
});

const CASES = RECORDS.flatMap((r) =>
  [1, 2, 4].flatMap((take) => [false, true].flatMap((userPatch) => [false, true].map((guest) => ({ r, take, userPatch, guest })))),
);

describe("starter songs are accepted by the Worker", () => {
  for (const c of CASES) {
    const name = `${c.r.id} take ${c.take}${c.userPatch ? " +user patch" : ""}${c.guest ? " +guest" : ""}`;
    it(name, async () => {
      const project = build(HOST, c.r.input, c.take, c, GUEST);
      // A distinct visitor per case keeps the hourly limit out of the way.
      const headers = { "content-type": "application/json", "CF-Connecting-IP": `203.0.113.${(CASES.indexOf(c) % 250) + 1}` };
      const res = await call(worker, "/api/songs", { method: "POST", headers, body: serializeProject(project) });
      expect(res.status).toBe(201);
      const { id } = (await res.json()) as { id: string };

      // The expected Project is the parse of the Canonical_Text the Worker stores (guest words from the catalog).
      const canon = canonicalizeSharedProject(project, (g) => (g === GUEST ? CATALOG_GUEST : null));
      expect(canon.ok).toBe(true);
      if (!canon.ok) return;
      const parsed = parseProjectText(serializeProject(canon.project), HOST);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const got = await call(worker, `/api/songs/${id}`);
      expect(got.status).toBe(200);
      const body = (await got.json()) as { id: string; project: ProjectFile };
      expect(body.id).toBe(id);
      expect(body.project).toEqual(parsed.project);
    });
  }
});
