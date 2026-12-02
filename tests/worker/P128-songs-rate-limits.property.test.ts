// P128 - Property 10: the hourly and daily limits are pure functions of their counters and the clock.
// The pure functions are checked over generated counters and clock times. A few D1-backed POSTs then
// set the counters directly in the tables and agree with them: 429 with Retry-After exactly when the
// pure function says refuse, other visitors and other hours unaffected, and an already-stored song
// still answers 200 at the daily cap.
// Validates: Requirements 5.3, 5.4, 5.5, 5.6, 5.9, 11.7

import { env } from "cloudflare:workers";
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import { serializeProject } from "../../src/app/audio/projectSchema.js";
import { initialProject } from "../../src/app/lib/projectState.js";
import { visitorKeyOf } from "../../src/worker/routes/songs.js";
import {
  DAILY_CAP,
  DAY_MS,
  HOURLY_LIMIT,
  HOUR_MS,
  dailyCapExceeded,
  dayKeyOf,
  hourWindowStart,
  hourlyLimitExceeded,
  secondsUntilDayEnd,
  secondsUntilHourEnd,
} from "../../src/worker/routes/songLimits.js";
import { resetStorage } from "../catalog/helpers.js";
import { call, makeWorker, NOW } from "./harness.js";
import { seedShop } from "./shop.js";

const IP = "203.0.113.9";
const HEADERS = { "content-type": "application/json", "CF-Connecting-IP": IP };
const DAY_START = Math.floor(NOW / DAY_MS) * DAY_MS;

/** Any clock time over a few years, and one inside NOW's UTC day (same US-wide date, so records stay cleared). */
const anyClock = fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2035, 0, 1) });
const clockToday = fc.integer({ min: DAY_START, max: DAY_START + DAY_MS - 1 });

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM shared_songs"),
    env.DB.prepare("DELETE FROM song_rate_limits"),
    env.DB.prepare("DELETE FROM song_daily_counts"),
    env.DB.prepare("DELETE FROM song_rate_salt"),
  ]);
  await seedShop();
});

describe("P128 pure limit functions", () => {
  it("the hourly limit refuses exactly when 20 are already counted", () => {
    fc.assert(
      fc.property(fc.nat({ max: 10_000 }), (count) => {
        expect(hourlyLimitExceeded(count)).toBe(count >= HOURLY_LIMIT);
        expect(HOURLY_LIMIT).toBe(20);
      }),
    );
  });

  it("the daily cap refuses exactly when 200 are already stored today", () => {
    fc.assert(
      fc.property(fc.nat({ max: 100_000 }), (count) => {
        expect(dailyCapExceeded(count)).toBe(count >= DAILY_CAP);
        expect(DAILY_CAP).toBe(200);
      }),
    );
  });

  it("the Nth counted request in an hour is refused iff N > 20, and a new hour starts from zero", () => {
    fc.assert(
      fc.property(anyClock, fc.integer({ min: 1, max: 60 }), (now, n) => {
        // Replay n requests against a counter that only counts allowed ones.
        let count = 0;
        let refused = 0;
        for (let i = 1; i <= n; i++) {
          if (hourlyLimitExceeded(count)) refused++;
          else count++;
        }
        expect(refused).toBe(Math.max(0, n - 20));
        // The next hour's window is a different key, so its counter is zero.
        expect(hourWindowStart(now + HOUR_MS)).toBe(hourWindowStart(now) + HOUR_MS);
        expect(hourlyLimitExceeded(0)).toBe(false);
      }),
    );
  });

  it("Retry-After is a whole number of seconds in 1..3600 (hour) and 1..86400 (day) that lands on the boundary", () => {
    fc.assert(
      fc.property(anyClock, (now) => {
        const h = secondsUntilHourEnd(now);
        const d = secondsUntilDayEnd(now);
        expect(Number.isInteger(h) && h >= 1 && h <= 3600).toBe(true);
        expect(Number.isInteger(d) && d >= 1 && d <= 86_400).toBe(true);
        expect(hourWindowStart(now + h * 1000)).toBe(hourWindowStart(now) + HOUR_MS);
        expect(dayKeyOf(now + d * 1000)).not.toBe(dayKeyOf(now));
        expect(dayKeyOf(now + d * 1000 - 1000)).toBe(dayKeyOf(now));
      }),
    );
  });

  it("the day key changes exactly at UTC midnight", () => {
    fc.assert(
      fc.property(anyClock, (now) => {
        expect(dayKeyOf(now)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        const midnight = Math.floor(now / DAY_MS) * DAY_MS;
        expect(dayKeyOf(midnight)).toBe(dayKeyOf(now));
        expect(dayKeyOf(midnight - 1)).not.toBe(dayKeyOf(now));
      }),
    );
  });
});

describe("P128 route agrees with the pure functions", () => {
  it("hourly: a stored counter value decides 429 with Retry-After, for this visitor and this hour only", async () => {
    const visitor = await visitorKeyOf(new Request("https://shop.test/api/songs", { method: "POST", headers: HEADERS }), env.DB);
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 30 }), clockToday, async (count, now) => {
        await env.DB.batch([env.DB.prepare("DELETE FROM song_rate_limits"), env.DB.prepare("DELETE FROM song_daily_counts")]);
        const start = hourWindowStart(now);
        await env.DB.batch([
          env.DB.prepare("INSERT INTO song_rate_limits (visitor_key, window_start, count) VALUES (?, ?, ?)").bind(visitor, start, count),
          // Other hour (already passed) and another visitor carry full counters that must not matter.
          env.DB.prepare("INSERT INTO song_rate_limits (visitor_key, window_start, count) VALUES (?, ?, 99)").bind(visitor, start - HOUR_MS),
          env.DB.prepare("INSERT INTO song_rate_limits (visitor_key, window_start, count) VALUES ('someone-else', ?, 99)").bind(start),
        ]);
        const worker = makeWorker({ now: () => now });
        const res = await call(worker, "/api/songs", { method: "POST", headers: HEADERS, body: "not json" });
        if (hourlyLimitExceeded(count)) {
          expect(res.status).toBe(429);
          expect(res.headers.get("retry-after")).toBe(String(secondsUntilHourEnd(now)));
        } else {
          expect(res.status).toBe(400);
        }
      }),
      { numRuns: 8 },
    );
  });

  it("hourly: the 20th request of an hour passes and the 21st is refused", async () => {
    const worker = makeWorker();
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await call(worker, "/api/songs", { method: "POST", headers: HEADERS, body: "not json" })).status);
    expect(statuses.slice(0, 20).every((s) => s === 400)).toBe(true);
    expect(statuses[20]).toBe(429);
  });

  it("daily: a stored counter value decides 429 for a new song, while a stored song still answers 200", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 260 }), clockToday, async (count, now) => {
        await env.DB.batch([
          env.DB.prepare("DELETE FROM shared_songs"),
          env.DB.prepare("DELETE FROM song_rate_limits"),
          env.DB.prepare("DELETE FROM song_daily_counts"),
        ]);
        const worker = makeWorker({ now: () => now });
        const stored = serializeProject(initialProject("cl-a-1", 100));
        const fresh = serializeProject({ ...initialProject("cl-a-1", 100), tempo: 101 });
        const first = await call(worker, "/api/songs", { method: "POST", headers: HEADERS, body: stored });
        expect(first.status).toBe(201);
        const { id } = (await first.json()) as { id: string };

        await env.DB.prepare("DELETE FROM song_daily_counts").run();
        await env.DB.prepare("INSERT INTO song_daily_counts (day, count) VALUES (?, ?)").bind(dayKeyOf(now), count).run();
        // Yesterday's full counter must not matter.
        await env.DB.prepare("INSERT INTO song_daily_counts (day, count) VALUES (?, 500)").bind(dayKeyOf(now - DAY_MS)).run();

        const again = await call(worker, "/api/songs", { method: "POST", headers: HEADERS, body: stored });
        expect(again.status).toBe(200);
        expect(await again.json()).toEqual({ id });

        const res = await call(worker, "/api/songs", { method: "POST", headers: HEADERS, body: fresh });
        if (dailyCapExceeded(count)) {
          expect(res.status).toBe(429);
          expect(res.headers.get("retry-after")).toBe(String(secondsUntilDayEnd(now)));
        } else {
          expect(res.status).toBe(201);
        }
      }),
      { numRuns: 8 },
    );
  });
});
