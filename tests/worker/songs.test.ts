// song-sharing task 4.2: POST /api/songs and the handleApi wiring. (The GET part arrives with task 4.3.)
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { serializeProject } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { defaultPadSettings, setPad } from "../../src/app/audio/padBank.js";
import { initialProject } from "../../src/app/lib/projectState.js";
import { dayKeyOf } from "../../src/worker/routes/songLimits.js";
import { brokenDb, call, envWith, expectRefusal, makeWorker, NOW } from "./harness.js";
import { seedShop } from "./shop.js";

const worker = makeWorker();

const JSON_HEADERS = { "content-type": "application/json", "CF-Connecting-IP": "203.0.113.9" };

function projectFor(recordId: string): ProjectFile {
  return initialProject(recordId, 100);
}

const post = (body: string, headers: Record<string, string> = JSON_HEADERS, w = worker, e: Env = env): Promise<Response> =>
  call(w, "/api/songs", { method: "POST", headers, body }, e);

const rows = async (): Promise<{ id: string; project_text: string }[]> =>
  (await env.DB.prepare("SELECT id, project_text FROM shared_songs").all<{ id: string; project_text: string }>()).results;

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM shared_songs"),
    env.DB.prepare("DELETE FROM song_rate_limits"),
    env.DB.prepare("DELETE FROM song_daily_counts"),
  ]);
  await seedShop();
});

describe("POST /api/songs", () => {
  it("stores a song of a cleared record (201), then answers a repeat with 200 and no new row", async () => {
    const text = serializeProject(projectFor("cl-a-1"));
    const first = await post(text);
    expect(first.status).toBe(201);
    const { id } = (await first.json()) as { id: string };
    expect(id).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(await rows()).toEqual([{ id, project_text: text }]);

    const again = await post(text);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ id });
    expect(await rows()).toHaveLength(1);
    const count = await env.DB.prepare("SELECT count FROM song_daily_counts WHERE day = ?").bind(dayKeyOf(NOW)).first<{ count: number }>();
    expect(count?.count).toBe(1);
  });

  it("answers 415 to a wrong content type, before counting the request", async () => {
    const res = await post(serializeProject(projectFor("cl-a-1")), { "content-type": "text/plain" });
    expect(res.status).toBe(415);
    expect(await rows()).toEqual([]);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM song_rate_limits").first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it("accepts a media type with parameters", async () => {
    const res = await post(serializeProject(projectFor("cl-a-1")), { ...JSON_HEADERS, "content-type": "Application/JSON; charset=utf-8" });
    expect(res.status).toBe(201);
  });

  it("answers 400 to text that is not a Project", async () => {
    for (const body of ["", "not json", "{}", '{"format":"gramophantom-project"}']) {
      const res = await post(body);
      expect(res.status).toBe(400);
    }
    expect(await rows()).toEqual([]);
  });

  it("answers 413 to a body over the cap", async () => {
    const res = await post("x".repeat(262145));
    expect(res.status).toBe(413);
    expect(await rows()).toEqual([]);
  });

  it("answers the Refusal and stores nothing when the Host_Record is not cleared", async () => {
    for (const id of ["ar-c-1", "hd-p-1", "hd-s-1", "hd-w-1", "lk-n-1", "no-such-record"]) {
      await expectRefusal(await post(serializeProject(projectFor(id))));
    }
    expect(await rows()).toEqual([]);
  });

  it("answers the Refusal when D1 throws", async () => {
    await expectRefusal(await post(serializeProject(projectFor("cl-a-1")), JSON_HEADERS, worker, envWith({ DB: brokenDb })));
  });

  it("stores typed text in Free_Text_Fields as defaults instead of refusing", async () => {
    const p = projectFor("cl-a-1");
    p.scenes[0] = { ...p.scenes[0]!, name: "My private verse" };
    p.banks[0] = { ...p.banks[0]!, name: "Secret kit" };
    const res = await post(serializeProject(p));
    expect(res.status).toBe(201);
    const [row] = await rows();
    expect(row?.project_text).not.toContain("My private verse");
    expect(row?.project_text).not.toContain("Secret kit");
    expect(row?.project_text).toContain('"name":"Bank A"');
    // The same song with other typed words is the same song.
    const q = projectFor("cl-a-1");
    q.scenes[0] = { ...q.scenes[0]!, name: "Other words" };
    expect((await post(serializeProject(q))).status).toBe(200);
    expect(await rows()).toHaveLength(1);
  });

  it("answers 400, naming no value, for an Identifier_Field outside its shape", async () => {
    const p = projectFor("cl-a-1");
    p.scenes[0] = { ...p.scenes[0]!, lanes: { "Odd Lane Name!": { mute: false, solo: false, locked: false } } };
    const res = await post(serializeProject(p));
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("Odd Lane");
    expect(await rows()).toEqual([]);
  });

  it("answers 429 with Retry-After for the 21st request of one visitor in an hour, without reading the body", async () => {
    for (let i = 0; i < 20; i++) await post("not json");
    const res = await post(serializeProject(projectFor("cl-a-1")));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(await rows()).toEqual([]);
  });

  it("answers 429 for a new song when the daily cap is reached, but still answers a stored song", async () => {
    const text = serializeProject(projectFor("cl-a-1"));
    const { id } = (await (await post(text)).json()) as { id: string };
    await env.DB.prepare("UPDATE song_daily_counts SET count = 200 WHERE day = ?").bind(dayKeyOf(NOW)).run();
    const again = await post(text);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ id });
    const fresh = await post(serializeProject({ ...projectFor("cl-a-1"), tempo: 101 }));
    expect(fresh.status).toBe(429);
    expect(Number(fresh.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(await rows()).toHaveLength(1);
  });
});

/** A Project on cl-a-1 with one Pad borrowing the voice of `guestId`, carrying typed guest words. */
function projectWithGuest(guestId: string): ProjectFile {
  const p = projectFor("cl-a-1");
  const bank = p.banks[0]!;
  const pad = { slice: { lane: "voice", start: 1, end: 2, record: guestId }, settings: defaultPadSettings(), label: "Typed label" };
  p.banks[0] = setPad(bank, 0, pad);
  p.guests = [{ id: guestId, title: "Typed title", artist: "Typed artist", stems: ["voice"] }];
  return p;
}

const get = (path: string, headers: Record<string, string> = {}, method = "GET"): Promise<Response> =>
  call(worker, path, { method, headers });

const share = async (p: ProjectFile): Promise<string> => {
  const res = await post(serializeProject(p));
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
};

describe("Guest_Records in POST /api/songs", () => {
  it("replaces a guest's title and artist with the catalog's", async () => {
    const id = await share(projectWithGuest("cl-b-1"));
    const [row] = await rows();
    expect(row?.id).toBe(id);
    expect(row?.project_text).toContain("Beta Stomp");
    expect(row?.project_text).toContain("Beta Orchestra");
    expect(row?.project_text).not.toContain("Typed title");
    expect(row?.project_text).not.toContain("Typed artist");
  });

  it("answers the Refusal and stores nothing when a guest is not cleared", async () => {
    for (const guest of ["ar-c-1", "hd-s-1", "hd-w-1", "no-such-record"]) {
      await expectRefusal(await post(serializeProject(projectWithGuest(guest))));
    }
    expect(await rows()).toEqual([]);
  });
});

describe("GET /api/songs/<id>", () => {
  it("answers 200 with the id and project, a 60-second cache and an ETag from the id", async () => {
    const text = serializeProject(projectFor("cl-a-1"));
    const { id } = (await (await post(text)).json()) as { id: string };
    const res = await get(`/api/songs/${id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(res.headers.get("etag")).toBe(`"${id}"`);
    const body = (await res.json()) as { id: string; project: ProjectFile };
    expect(body.id).toBe(id);
    expect(body.project.recordId).toBe("cl-a-1");
  });

  it("serves the catalog's guest title and artist", async () => {
    const id = await share(projectWithGuest("cl-b-1"));
    const body = (await (await get(`/api/songs/${id}`)).json()) as { project: ProjectFile };
    expect(body.project.guests).toEqual([{ id: "cl-b-1", title: "Beta Stomp", artist: "Beta Orchestra", stems: ["voice"] }]);
  });

  it("answers HEAD with the GET headers and no body", async () => {
    const id = await share(projectFor("cl-a-1"));
    const res = await get(`/api/songs/${id}`, {}, "HEAD");
    expect(res.status).toBe(200);
    expect(res.headers.get("etag")).toBe(`"${id}"`);
    expect(await res.text()).toBe("");
  });

  it("answers 304 with no body when If-None-Match matches", async () => {
    const id = await share(projectFor("cl-a-1"));
    const res = await get(`/api/songs/${id}`, { "if-none-match": `"${id}"` });
    expect(res.status).toBe(304);
    expect(res.headers.get("etag")).toBe(`"${id}"`);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(await res.text()).toBe("");
    expect((await get(`/api/songs/${id}`, { "if-none-match": '"other"' })).status).toBe(200);
  });

  it("answers the Refusal for an unknown id, a malformed id and HEAD of either", async () => {
    await expectRefusal(await get("/api/songs/AAAAAAAAAAAAAAAA"));
    await expectRefusal(await get("/api/songs/AAAAAAAAAAAAAAAA", {}, "HEAD"), "HEAD");
    for (const bad of ["short", "AAAAAAAAAAAAAAAAA", "AAAAAAAAAAAAAAA!", "AAAAAAAA%2FAAAAAAA"]) {
      await expectRefusal(await get(`/api/songs/${bad}`));
    }
    await expectRefusal(await get("/api/songs/AAAAAAAAAAAAAAAA/extra"));
  });

  it("answers the Refusal when the stored text no longer parses", async () => {
    const id = await share(projectFor("cl-a-1"));
    await env.DB.prepare("UPDATE shared_songs SET project_text = ? WHERE id = ?").bind("not a project", id).run();
    await expectRefusal(await get(`/api/songs/${id}`));
    await expectRefusal(await get(`/api/songs/${id}`, { "if-none-match": `"${id}"` }));
  });

  it("answers the Refusal on the next request after the record is withdrawn, even with a matching If-None-Match", async () => {
    const id = await share(projectFor("cl-a-1"));
    expect((await get(`/api/songs/${id}`, { "if-none-match": `"${id}"` })).status).toBe(304);
    await env.DB.prepare("UPDATE sides SET withdrawn = 1 WHERE id = 'cl-a-1'").run();
    await expectRefusal(await get(`/api/songs/${id}`, { "if-none-match": `"${id}"` }));
    await expectRefusal(await get(`/api/songs/${id}`));
    await expectRefusal(await get(`/api/songs/${id}`, {}, "HEAD"), "HEAD");
  });

  it("answers the Refusal when a guest record is withdrawn after storing", async () => {
    const id = await share(projectWithGuest("cl-b-1"));
    await env.DB.prepare("UPDATE sides SET withdrawn = 1 WHERE id = 'cl-b-1'").run();
    await expectRefusal(await get(`/api/songs/${id}`, { "if-none-match": `"${id}"` }));
  });

  it("answers the Refusal when D1 throws", async () => {
    const res = await call(worker, "/api/songs/AAAAAAAAAAAAAAAA", {}, envWith({ DB: brokenDb }));
    await expectRefusal(res);
  });
});

describe("methods on /api/*", () => {
  it("answers 405 with Allow: POST to every other method on /api/songs", async () => {
    for (const method of ["GET", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
      const res = await call(worker, "/api/songs", { method });
      expect(res.status, method).toBe(405);
      expect(res.headers.get("allow"), method).toBe("POST");
      expect(res.headers.get("cache-control"), method).toBe("no-store");
    }
  });

  it("answers 405 with Allow: GET to the write methods on /api/songs/<id>", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      const res = await call(worker, "/api/songs/AAAAAAAAAAAAAAAA", { method });
      expect(res.status, method).toBe(405);
      expect(res.headers.get("allow"), method).toBe("GET");
    }
  });

  it("keeps every other /api path at 405 with Allow: GET", async () => {
    for (const path of ["/api/crates", "/api/records/cl-a-1", "/api/nothing"]) {
      for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
        const res = await call(worker, path, { method });
        expect(res.status, `${method} ${path}`).toBe(405);
        expect(res.headers.get("allow"), `${method} ${path}`).toBe("GET");
      }
    }
  });
});
