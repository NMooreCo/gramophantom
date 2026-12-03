// song-timing part 3 (R2.9 to R2.11): the Worker stores a shared song's fixed form names (Intro, Verse, Chorus,
// Break) and replaces any other Scene name with its letter, and the same Project gives one Song_Id.
// Same harness as starterSongsPost.test.ts.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { serializeProject } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { RECORDS, build } from "../app/audio/starterSongs.js";
import { call, makeWorker } from "./harness.js";
import { seedShop } from "./shop.js";

const worker = makeWorker();
const HOST = "cl-a-1";

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM shared_songs"),
    env.DB.prepare("DELETE FROM song_rate_limits"),
    env.DB.prepare("DELETE FROM song_daily_counts"),
  ]);
  await seedShop();
});

const post = (project: ProjectFile, ip: string) =>
  call(worker, "/api/songs", {
    method: "POST",
    headers: { "content-type": "application/json", "CF-Connecting-IP": ip },
    body: serializeProject(project),
  });

describe("shared Scene names (song-timing 3)", () => {
  it("keeps the form names, stores free text as the letter, and gives one id for one Project", async () => {
    const starter = build(HOST, RECORDS[0]!.input, 1, { userPatch: false, guest: false });
    const project: ProjectFile = {
      ...starter,
      scenes: starter.scenes.map((s, i) => (s === null ? null : i === 3 ? { ...s, name: "my secret riff" } : s)),
    };
    const first = await post(project, "203.0.113.7");
    expect(first.status).toBe(201);
    const { id } = (await first.json()) as { id: string };

    const got = await call(worker, `/api/songs/${id}`);
    const stored = (await got.json()) as { project: ProjectFile };
    const names = stored.project.scenes.slice(0, 4).map((s) => s?.name);
    expect(names).toEqual(["Intro", "Verse", "Chorus", "D"]);
    expect(JSON.stringify(stored)).not.toContain("my secret riff");

    const again = await post(project, "203.0.113.8");
    expect([200, 201]).toContain(again.status);
    expect(((await again.json()) as { id: string }).id).toBe(id);
  });
});
