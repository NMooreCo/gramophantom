// SqlPort over D1 and ObjectPort over R2. Failures propagate so that callers refuse.

import type { ObjectPort, SqlPort, SqlRow, SqlStatement, SqlValue } from "../catalog/ports.js";

export function d1SqlPort(db: D1Database): SqlPort {
  const prepare = (sql: string, params: SqlValue[] = []): D1PreparedStatement => db.prepare(sql).bind(...params);
  return {
    async run(sql, params) {
      await prepare(sql, params).run();
    },
    async all(sql, params) {
      const result = await prepare(sql, params).all<SqlRow>();
      return result.results;
    },
    async batch(statements: SqlStatement[]) {
      if (statements.length === 0) return;
      await db.batch(statements.map((s) => prepare(s.sql, s.params)));
    },
  };
}

export function r2ObjectPort(bucket: R2Bucket): ObjectPort {
  return {
    async put(key, bytes) {
      await bucket.put(key, bytes);
    },
    async head(key) {
      const head = await bucket.head(key);
      return head === null ? null : { size: head.size };
    },
    async get(key) {
      const object = await bucket.get(key);
      return object === null ? null : new Uint8Array(await object.arrayBuffer());
    },
  };
}
