// Helpers for tests that run in workerd with local D1 and R2.
// The workerd project does not isolate storage between tests (see the design, Decisions item 10),
// so a test that writes calls these in `beforeEach`.

import { discColumns, resultColumns, sideColumns, upsert } from "../../src/catalog/importer.js";
import policy from "../../src/catalog/policy.js";
import type { SqlPort, SqlStatement } from "../../src/catalog/ports.js";
import type { ManifestFile } from "../../src/catalog/manifest.js";
import type { BlobSource } from "../../src/catalog/ports.js";
import type { StoredDisc } from "../../src/catalog/types.js";
import type { CalendarDate } from "../../src/rights/index.js";
import { materializeManifestFile } from "./generators.js";
import type { StemCase, StoreState } from "./generators.js";

/** Child tables first, so foreign keys never block a delete. */
export const CATALOG_TABLES = ["unlock_runs", "stems", "gate_results", "sides", "discs"] as const;

/** Empties every catalog table. Tables that do not exist yet (before migration 0001) are skipped. */
export async function resetTables(db: D1Database): Promise<void> {
  for (const table of CATALOG_TABLES) {
    const exists = await db
      .prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?1")
      .bind(table)
      .first();
    if (exists !== null) {
      await db.prepare(`DELETE FROM ${table}`).run();
    }
  }
}

/** Deletes every object in the bucket, page by page. */
export async function clearBucket(bucket: R2Bucket): Promise<void> {
  let cursor: string | undefined;
  do {
    const page = await bucket.list(cursor === undefined ? {} : { cursor });
    if (page.objects.length > 0) {
      await bucket.delete(page.objects.map((o) => o.key));
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor !== undefined);
}

/**
 * Writes a Store state straight into D1 through the importer's row encoders, so that Withdrawn
 * and every rating can be set (the importer alone sets neither in one step). The stored gate
 * result is the Policy's, evaluated for `date`.
 *
 * D1's CHECK constraint allows only the four ratings, so a side generated with an invalid rating
 * is stored as `pending`; both are hidden and refused the same way.
 */
export async function seedState(db: SqlPort, state: StoreState, date: CalendarDate): Promise<void> {
  for (const disc of state.discs) {
    const stored: StoredDisc = {
      ...disc,
      sides: disc.sides.map((s) => ({ ...s, rating: s.rating === "invalid" ? "pending" : s.rating })) as StoredDisc["sides"],
    };
    const assessment = policy.assessDisc({ ok: true, value: stored }, date);
    const statements: SqlStatement[] = [upsert("discs", "id", discColumns(stored))];
    for (const side of stored.sides) statements.push(upsert("sides", "id", sideColumns(side)));
    stored.sides.forEach((side, i) => {
      const gate = assessment.sides[i]?.gate;
      if (gate === null || gate === undefined) throw new Error("seedState: no gate result");
      statements.push(upsert("gate_results", "side_id", resultColumns(side.id, gate, date)));
    });
    await db.batch(statements);
  }
}

export interface PublishRun {
  manifest: { format: string; files: ManifestFile[] };
  io: BlobSource;
  /** The bytes behind each manifest file, by R2 key. */
  bytes: Map<string, Uint8Array>;
  /** Each file with the R2 key it would be stored under and the case's corruption flag. */
  files: { key: string; file: ManifestFile; corrupt: StemCase["corrupt"] }[];
}

/**
 * Builds a manifest from generated stem cases, spreading them over the state's sides.
 * A case whose key repeats an earlier one is dropped, so every key has one set of bytes.
 */
export async function buildPublishRun(state: StoreState, cases: StemCase[]): Promise<PublishRun> {
  const sideIds = state.discs.flatMap((d) => d.sides.map((s) => s.id));
  const bytes = new Map<string, Uint8Array>();
  const byPath = new Map<string, Uint8Array>();
  const files: PublishRun["files"] = [];
  for (const [i, c] of cases.entries()) {
    const sideId = sideIds[i % sideIds.length]!;
    const built = await materializeManifestFile(c, sideId);
    const key = `${sideId}/${built.file.kind}.${built.file.format}`;
    if (bytes.has(key)) continue;
    bytes.set(key, built.bytes);
    byPath.set(built.file.path, built.bytes);
    files.push({ key, file: built.file, corrupt: c.corrupt });
  }
  return {
    manifest: { format: "gramophantom-manifest/1", files: files.map((f) => f.file) },
    io: { readFile: async (path) => byPath.get(path) ?? null },
    bytes,
    files,
  };
}

/** Every stem row and R2 object, for before-and-after comparisons. */
export async function dumpStorage(db: SqlPort, bucket: R2Bucket) {
  const rows = await db.all("SELECT * FROM stems ORDER BY r2_key");
  const listed = await bucket.list();
  const objects = await Promise.all(
    listed.objects.map(async (o) => {
      const body = await bucket.get(o.key);
      return { key: o.key, size: o.size, etag: o.etag, uploaded: o.uploaded.getTime(), bytes: Array.from(new Uint8Array(await body!.arrayBuffer())) };
    }),
  );
  return { rows, objects };
}

/** Resets D1 and R2 together. */
export async function resetStorage(db: D1Database, bucket: R2Bucket): Promise<void> {
  await resetTables(db);
  await clearBucket(bucket);
}
