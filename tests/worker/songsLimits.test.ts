// song-sharing R5.1-R5.4, R5.7-R5.9, R2.2: the D1 helpers behind POST /api/songs.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { countRequest, dailyCapReached, MAX_SONG_BYTES, readCapped, visitorKeyOf } from "../../src/worker/routes/songs.js";
import { dayKeyOf, hourWindowStart, HOUR_MS } from "../../src/worker/routes/songLimits.js";
import type { WorkerDeps } from "../../src/worker/deps.js";
import { NOW } from "./harness.js";

const at = (now: number): WorkerDeps => ({ now: () => now }) as WorkerDeps;
const reqFrom = (ip: string): Request => new Request("https://shop.test/api/songs", { method: "POST", headers: { "CF-Connecting-IP": ip } });

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM song_rate_limits"),
    env.DB.prepare("DELETE FROM song_daily_counts"),
    env.DB.prepare("DELETE FROM song_rate_salt"),
  ]);
});

describe("visitorKeyOf", () => {
  it("gives 24 base64url characters, stable per IP, different across IPs, and never the IP", async () => {
    const a = await visitorKeyOf(reqFrom("203.0.113.7"), env.DB);
    expect(a).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(await visitorKeyOf(reqFrom("203.0.113.7"), env.DB)).toBe(a);
    expect(await visitorKeyOf(reqFrom("203.0.113.8"), env.DB)).not.toBe(a);
    const dump = JSON.stringify((await env.DB.prepare("SELECT * FROM song_rate_salt").all()).results);
    expect(dump).not.toContain("203.0.113");
  });

  it("two concurrent first requests end with one salt and the same key", async () => {
    const keys = await Promise.all([visitorKeyOf(reqFrom("198.51.100.1"), env.DB), visitorKeyOf(reqFrom("198.51.100.1"), env.DB)]);
    expect(keys[0]).toBe(keys[1]);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM song_rate_salt").first<{ n: number }>();
    expect(n?.n).toBe(1);
  });
});

describe("countRequest", () => {
  it("allows 20 and refuses the 21st in one hour; others are unaffected", async () => {
    const deps = at(NOW);
    for (let i = 0; i < 20; i++) expect(await countRequest(env.DB, deps, "visitor-a")).toBe(false);
    expect(await countRequest(env.DB, deps, "visitor-a")).toBe(true);
    expect(await countRequest(env.DB, deps, "visitor-a")).toBe(true);
    expect(await countRequest(env.DB, deps, "visitor-b")).toBe(false);
    expect(await countRequest(env.DB, at(NOW + HOUR_MS), "visitor-a")).toBe(false);
  });

  it("deletes counter rows whose hour or day has passed", async () => {
    await env.DB.prepare("INSERT INTO song_rate_limits (visitor_key, window_start, count) VALUES ('old', ?, 5)").bind(hourWindowStart(NOW) - HOUR_MS).run();
    await env.DB.prepare("INSERT INTO song_daily_counts (day, count) VALUES ('2000-01-01', 3)").run();
    await env.DB.prepare("INSERT INTO song_daily_counts (day, count) VALUES (?, 3)").bind(dayKeyOf(NOW)).run();
    await countRequest(env.DB, at(NOW), "visitor-a");
    const old = await env.DB.prepare("SELECT COUNT(*) AS n FROM song_rate_limits WHERE visitor_key = 'old'").first<{ n: number }>();
    expect(old?.n).toBe(0);
    const days = await env.DB.prepare("SELECT day FROM song_daily_counts").all<{ day: string }>();
    expect(days.results.map((d) => d.day)).toEqual([dayKeyOf(NOW)]);
  });
});

describe("dailyCapReached", () => {
  it("is false below 200 and true at 200 for today only", async () => {
    const deps = at(NOW);
    expect(await dailyCapReached(env.DB, deps)).toBe(false);
    await env.DB.prepare("INSERT INTO song_daily_counts (day, count) VALUES (?, 199)").bind(dayKeyOf(NOW)).run();
    expect(await dailyCapReached(env.DB, deps)).toBe(false);
    await env.DB.prepare("UPDATE song_daily_counts SET count = 200").run();
    expect(await dailyCapReached(env.DB, deps)).toBe(true);
    expect(await dailyCapReached(env.DB, at(NOW + 86_400_000))).toBe(false);
  });
});

describe("readCapped", () => {
  const chunked = (sizes: number[], pulled: { n: number }): ReadableStream<Uint8Array> => {
    let i = 0;
    return new ReadableStream<Uint8Array>({
      pull(c) {
        if (i >= sizes.length) return c.close();
        const size = sizes[i++]!;
        pulled.n += size;
        c.enqueue(new Uint8Array(size).fill(97));
      },
    }, { highWaterMark: 0 });
  };

  it("returns the text when within the cap, including exactly at it", async () => {
    expect(await readCapped(new Response("héllo").body, MAX_SONG_BYTES)).toBe("héllo");
    expect(await readCapped(new Response("a".repeat(10)).body, 10)).toBe("a".repeat(10));
    expect(await readCapped(null, 10)).toBe("");
  });

  it("stops reading past the cap", async () => {
    const pulled = { n: 0 };
    const res = await readCapped(chunked(Array(1000).fill(1000), pulled), MAX_SONG_BYTES);
    expect(res).toBe("too-large");
    expect(pulled.n).toBeLessThanOrEqual(MAX_SONG_BYTES + 1000);
  });
});
