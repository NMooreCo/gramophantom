// Shared by the route tests (workerd). Builds a Worker with a fixed clock, calls it, and seeds
// stems into D1 and R2. The catalog itself is seeded with `importCatalog` and the builders.

import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { importCatalog } from "../../src/catalog/importer.js";
import type { SqlPort } from "../../src/catalog/ports.js";
import type { CatalogFile, StemFormat, StemKind, StemStatus } from "../../src/catalog/types.js";
import type { Bio } from "../../src/catalog/bios.js";
import { d1SqlPort } from "../../src/worker/d1-store.js";
import { createWorker } from "../../src/worker/index.js";
import { refusal } from "../../src/worker/response.js";
import type { WorkerDeps } from "../../src/worker/deps.js";
import { TODAY } from "../catalog/builders.js";

/** 12:00 UTC on 2026-11-20, whose US-wide date is `TODAY`. */
export const NOW = Date.UTC(2026, 10, 20, 12, 0, 0);

export const db: SqlPort = d1SqlPort(env.DB);

export type TestWorker = ReturnType<typeof createWorker>;

export function makeWorker(overrides: Partial<WorkerDeps> = {}): TestWorker {
  return createWorker({ now: () => NOW, log: () => {}, ...overrides });
}

export async function call(worker: TestWorker, path: string, init?: RequestInit, testEnv: Env = env): Promise<Response> {
  return worker.fetch(new Request(`https://shop.test${path}`, init), testEnv);
}

export async function seedCatalog(file: CatalogFile, bios: Map<string, Bio> = new Map()): Promise<void> {
  await importCatalog(db, file, bios, TODAY, { withdrawMissing: false });
}

export interface StemSeed {
  sideId: string;
  kind: StemKind;
  format: StemFormat;
  bytes: Uint8Array;
  status?: StemStatus;
  model?: string | null;
  version?: string | null;
  /** Store this size in D1 instead of the real one, to test a size mismatch. */
  claimedBytes?: number;
  /** Write the stem row but no R2 object. */
  skipObject?: boolean;
}

export const keyOf = (s: { sideId: string; kind: string; format: string }): string => `${s.sideId}/${s.kind}.${s.format}`;

export async function seedStem(seed: StemSeed): Promise<string> {
  const key = keyOf(seed);
  await db.run(
    "INSERT INTO stems (side_id, kind, format, r2_key, bytes, sha256, source_url, model, model_version, settings_json, quality_json, status) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      seed.sideId,
      seed.kind,
      seed.format,
      key,
      seed.claimedBytes ?? seed.bytes.length,
      "a".repeat(64),
      "https://example.org/stem",
      seed.model === undefined ? "test-model" : seed.model,
      seed.version === undefined ? "1.0" : seed.version,
      JSON.stringify({ steps: 3 }),
      JSON.stringify({ snr: 12 }),
      seed.status ?? "published",
    ],
  );
  if (seed.skipObject !== true) await env.AUDIO.put(key, seed.bytes);
  return key;
}

export const headersOf = (r: Response): Record<string, string> => Object.fromEntries([...r.headers.entries()].sort());

/** Asserts that `res` is the single Refusal: same status, headers and body as `refusal(method)`. */
export async function expectRefusal(res: Response, method: "GET" | "HEAD" = "GET"): Promise<void> {
  const expected = refusal(method);
  expect(res.status).toBe(404);
  expect(headersOf(res)).toEqual(headersOf(expected));
  expect(await res.text()).toBe(await expected.text());
}

/** A D1 stand-in whose every call throws, for fail-closed tests. */
export const brokenDb = {
  prepare() {
    throw new Error("D1 is down");
  },
  batch() {
    throw new Error("D1 is down");
  },
} as unknown as D1Database;

export function envWith(over: Partial<Pick<Env, "DB" | "AUDIO" | "ASSETS">>): Env {
  return { ASSETS: env.ASSETS, DB: env.DB, AUDIO: env.AUDIO, ...over } as unknown as Env;
}

/** `n` bytes counting 0, 1, 2 ... 255, 0, 1 ... so a range can be checked byte by byte. */
export function countingBytes(n: number): Uint8Array {
  return Uint8Array.from({ length: n }, (_, i) => i % 256);
}
