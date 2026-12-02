// Impure D1 helpers for POST /api/songs (song-sharing task 4.1). The routes come in 4.2.
// Every limit decision is made by the pure functions in songLimits.ts. The visitor's IP is only
// ever a local variable: it is hashed and dropped, never stored, logged or returned.

import { parseProjectText, serializeProject } from "../../app/audio/projectSchema.js";
import { canonicalizeSharedProject, SONG_ID_PATTERN, songId } from "../../app/audio/sharedProject.js";
import type { GuestCatalogLookup } from "../../app/audio/sharedProject.js";
import { d1SqlPort } from "../d1-store.js";
import type { WorkerDeps } from "../deps.js";
import { json, methodNotAllowed, refusal } from "../response.js";
import { lookupSide, today } from "./common.js";
import {
  dailyCapExceeded,
  dayKeyOf,
  hourlyLimitExceeded,
  hourWindowStart,
  secondsUntilDayEnd,
  secondsUntilHourEnd,
} from "./songLimits.js";

/** The largest request body (and Canonical_Text) in bytes. */
export const MAX_SONG_BYTES = 262144;

const VISITOR_KEY_LENGTH = 24;

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The shop's one salt. Created race-safely: insert-or-ignore, then read whichever row won. */
async function readSalt(db: D1Database): Promise<string> {
  const fresh = base64url(crypto.getRandomValues(new Uint8Array(16)));
  await db.prepare("INSERT OR IGNORE INTO song_rate_salt (id, salt) VALUES (1, ?)").bind(fresh).run();
  const row = await db.prepare("SELECT salt FROM song_rate_salt WHERE id = 1").first<{ salt: string }>();
  if (row === null) throw new Error("salt row missing");
  return row.salt;
}

/** Salted SHA-256 of `CF-Connecting-IP`, first 24 base64url characters. */
export async function visitorKeyOf(request: Request, db: D1Database): Promise<string> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "";
  const salt = await readSalt(db);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${ip}`));
  return base64url(new Uint8Array(digest)).slice(0, VISITOR_KEY_LENGTH);
}

/**
 * Counts one request for the visitor in the current hour and says whether it is over the limit.
 * Passed windows and days are deleted first. A refused request does not raise the counter.
 */
export async function countRequest(db: D1Database, deps: WorkerDeps, visitorKey: string): Promise<boolean> {
  const now = deps.now();
  const windowStart = hourWindowStart(now);
  await db.batch([
    db.prepare("DELETE FROM song_rate_limits WHERE window_start < ?").bind(windowStart),
    db.prepare("DELETE FROM song_daily_counts WHERE day < ?").bind(dayKeyOf(now)),
  ]);
  const row = await db
    .prepare("SELECT count FROM song_rate_limits WHERE visitor_key = ? AND window_start = ?")
    .bind(visitorKey, windowStart)
    .first<{ count: number }>();
  if (hourlyLimitExceeded(row === null ? 0 : row.count)) return true;
  await db
    .prepare(
      "INSERT INTO song_rate_limits (visitor_key, window_start, count) VALUES (?, ?, 1) " +
        "ON CONFLICT (visitor_key, window_start) DO UPDATE SET count = count + 1",
    )
    .bind(visitorKey, windowStart)
    .run();
  return false;
}

/** True when today's (UTC) new-song count has reached the daily cap. */
export async function dailyCapReached(db: D1Database, deps: WorkerDeps): Promise<boolean> {
  const row = await db
    .prepare("SELECT count FROM song_daily_counts WHERE day = ?")
    .bind(dayKeyOf(deps.now()))
    .first<{ count: number }>();
  return dailyCapExceeded(row === null ? 0 : row.count);
}

/**
 * Reads at most `cap` bytes of a body as UTF-8 text. Returns "too-large" as soon as more than
 * `cap` bytes have arrived, and cancels the stream so nothing past that chunk is read.
 */
export async function readCapped(body: ReadableStream<Uint8Array> | null, cap: number): Promise<string | "too-large"> {
  if (body === null) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      return "too-large";
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

// ─── Routes (task 4.2: POST; GET comes in 4.3) ──────────────────────────────

const MAX_GUEST_TEXT = 120;

/** A short plain-text answer. Nothing from the request or the Project is put in it. */
function plain(status: number, message: string, headers: Record<string, string> = {}): Response {
  return new Response(`${message}\n`, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}

const mediaTypeOf = (request: Request): string => (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();

/** Routes /api/songs and /api/songs/<id>. `id` is the optional path segment after "songs". */
export async function handleSongs(request: Request, env: Env, deps: WorkerDeps, id: string | undefined): Promise<Response> {
  const method = request.method;
  if (id === undefined) return method === "POST" ? postSong(request, env, deps) : methodNotAllowed("POST");
  if (method === "GET" || method === "HEAD") return getSong(request, env, deps, id, method);
  return methodNotAllowed("GET");
}

/**
 * GET and HEAD /api/songs/<id>. Every Used_Record is checked again on every request, so a withdrawn
 * record is refused on the next request, including one that carries a matching If-None-Match.
 * Every failure, including a throw, is the Refusal.
 */
async function getSong(request: Request, env: Env, deps: WorkerDeps, id: string, method: "GET" | "HEAD"): Promise<Response> {
  try {
    if (!SONG_ID_PATTERN.test(id)) return refusal(method);
    const row = await env.DB.prepare("SELECT project_text FROM shared_songs WHERE id = ?").bind(id).first<{ project_text: string }>();
    if (row === null) return refusal(method);
    const parsed = parseProjectText(row.project_text);
    if (!parsed.ok) return refusal(method);
    const used = [parsed.project.recordId, ...parsed.project.guests.map((g) => g.id)];
    if (!(await allCleared(env, deps, used))) return refusal(method);

    const etag = `"${id}"`;
    const headers = { "cache-control": "public, max-age=60", etag };
    if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    const res = json({ id, project: parsed.project }, 200, headers);
    return method === "HEAD" ? new Response(null, { status: 200, headers: res.headers }) : res;
  } catch {
    return refusal(method);
  }
}

/** Title and artist for each Guest_Entry, as the catalog has them. Unknown or unreadable ids are left out. */
async function guestLookup(env: Env, deps: WorkerDeps, ids: readonly string[]): Promise<GuestCatalogLookup> {
  const date = today(deps);
  const found = new Map<string, { title: string; artist: string }>();
  if (date !== null) {
    const db = d1SqlPort(env.DB);
    for (const id of ids) {
      const r = await lookupSide(db, deps, id, date);
      if (r.ok) found.set(id, { title: r.side.title.slice(0, MAX_GUEST_TEXT), artist: r.side.performers.slice(0, MAX_GUEST_TEXT) });
    }
  }
  return (guestId) => found.get(guestId) ?? null;
}

/** True when every record is a Cleared_Record for the US-wide date, decided exactly as record() in api.ts does. */
async function allCleared(env: Env, deps: WorkerDeps, ids: readonly string[]): Promise<boolean> {
  const date = today(deps);
  if (date === null) return false;
  const db = d1SqlPort(env.DB);
  for (const id of ids) {
    const found = await lookupSide(db, deps, id, date);
    if (!found.ok) return false;
    const page = deps.policy.decideRecordPage(found.assessment);
    if (!page.allow || page.value.status !== "cleared") return false;
  }
  return true;
}

async function postSong(request: Request, env: Env, deps: WorkerDeps): Promise<Response> {
  const visitorKey = await visitorKeyOf(request, env.DB);
  if (mediaTypeOf(request) !== "application/json") return plain(415, "Send the song as application/json.");

  if (await countRequest(env.DB, deps, visitorKey)) {
    return plain(429, "Too many songs have been shared just now. Try again later.", {
      "retry-after": String(secondsUntilHourEnd(deps.now())),
    });
  }

  const body = await readCapped(request.body, MAX_SONG_BYTES);
  if (body === "too-large") return plain(413, "That song is too large.");

  const parsed = parseProjectText(body);
  if (!parsed.ok) return plain(400, "That is not a readable song.");

  const lookup = await guestLookup(env, deps, parsed.project.guests.map((g) => g.id));
  const canon = canonicalizeSharedProject(parsed.project, lookup);
  if (!canon.ok) return plain(400, "That song holds a value the shop does not accept.");

  const text = serializeProject(canon.project);
  if (new TextEncoder().encode(text).length > MAX_SONG_BYTES) return plain(413, "That song is too large.");

  const used = [canon.project.recordId, ...canon.project.guests.map((g) => g.id)];
  if (!(await allCleared(env, deps, used))) return refusal();

  const id = await songId(text);
  const existing = await env.DB.prepare("SELECT id FROM shared_songs WHERE id = ?").bind(id).first<{ id: string }>();
  if (existing !== null) return json({ id }, 200);

  if (await dailyCapReached(env.DB, deps)) {
    return plain(429, "The shop has taken in all the songs it can today. Try again tomorrow.", {
      "retry-after": String(secondsUntilDayEnd(deps.now())),
    });
  }

  // One batch: the insert, then a daily count only if that insert added a row (changes() is 0 when a
  // concurrent request stored the same song first).
  const now = deps.now();
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO shared_songs (id, project_text, stored_at) VALUES (?, ?, ?)").bind(id, text, now),
    env.DB
      .prepare(
        "INSERT INTO song_daily_counts (day, count) SELECT ?, 1 WHERE changes() > 0 " +
          "ON CONFLICT (day) DO UPDATE SET count = count + 1",
      )
      .bind(dayKeyOf(now)),
  ]);
  return json({ id }, 201);
}
