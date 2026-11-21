// Applies migrations/*.sql through a SqlPort, so the scripts can start on an empty local database.
// It replaces `cf d1 migrations apply`, which needs a UUID and prompts. Safe to run twice:
// every CREATE gets IF NOT EXISTS, so existing tables and indexes are left alone.

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { SqlPort } from "../ports.js";

/** The statements in a migration file: comment lines dropped, split on `;`, CREATEs made idempotent. */
export function migrationStatements(text: string): string[] {
  const withoutComments = text
    .split(/\r\n|\n|\r/)
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
  return withoutComments
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s !== "")
    .map((s) => s.replace(/^CREATE (TABLE|INDEX|UNIQUE INDEX) (?!IF NOT EXISTS)/, "CREATE $1 IF NOT EXISTS "));
}

export async function applyMigrations(db: SqlPort, dir = "migrations"): Promise<number> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  let applied = 0;
  for (const file of files) {
    const text = await readFile(path.join(dir, file), "utf8");
    const statements = migrationStatements(text).map((sql) => ({ sql, params: [] }));
    await db.batch(statements);
    applied += statements.length;
  }
  return applied;
}
