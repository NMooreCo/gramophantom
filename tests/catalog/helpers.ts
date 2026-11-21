// Helpers for tests that run in workerd with local D1 and R2.
// The workerd project does not isolate storage between tests (see the design, Decisions item 10),
// so a test that writes calls these in `beforeEach`.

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

/** Resets D1 and R2 together. */
export async function resetStorage(db: D1Database, bucket: R2Bucket): Promise<void> {
  await resetTables(db);
  await clearBucket(bucket);
}
