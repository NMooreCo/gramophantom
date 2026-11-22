// Tests for the cf CLI adapter's command building. Nothing here runs `cf`.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import config from "../../../cloudflare.config.ts";
import {
  D1_BINDING,
  LOCAL_D1_ID,
  LOCAL_R2_BUCKET,
  WORKER_NAME,
  bindStatement,
  buildCfCommand,
  localD1Id,
} from "../../../src/catalog/cli/cf-ports.ts";
import { UPSERT_STEM } from "../../../src/catalog/publisher.ts";
import { migrationStatements } from "../../../src/catalog/cli/schema.ts";
import migrationSql from "../../../migrations/0001_catalog.sql?raw";

const noEnv: Record<string, string | undefined> = {};

describe("local identifiers", () => {
  it("builds the D1 id from the binding name and the Worker name", () => {
    expect(localD1Id(noEnv)).toBe("DB-gramophantom");
    expect(LOCAL_D1_ID).toBe(process.env.GP_LOCAL_D1_ID ?? "DB-gramophantom");
  });

  it("lets GP_LOCAL_D1_ID override the id", () => {
    expect(localD1Id({ GP_LOCAL_D1_ID: "other" })).toBe("other");
    expect(localD1Id({ GP_LOCAL_D1_ID: "" })).toBe("DB-gramophantom");
  });

  it("matches the Worker name and DB binding in cloudflare.config.ts", () => {
    const worker = (config as { worker: { name: string; env: Record<string, unknown> } }).worker;
    expect(WORKER_NAME).toBe(worker.name);
    expect(Object.keys(worker.env)).toContain(D1_BINDING);
  });

  it("names the local bucket gramophantom-audio", () => {
    expect(LOCAL_R2_BUCKET).toBe(process.env.GP_LOCAL_R2_BUCKET ?? "gramophantom-audio");
  });
});

describe("buildCfCommand", () => {
  const batch = [{ sql: "SELECT ?1", params: ["x"] }];

  it("pins every argument of a D1 batch and ends with --local", () => {
    expect(buildCfCommand({ kind: "d1-batch", batch }, { remote: false }, noEnv)).toEqual([
      "d1",
      "raw",
      "DB-gramophantom",
      "--batch",
      JSON.stringify(batch),
      "--quiet",
      "--local",
    ]);
  });

  it("pins every argument of an R2 put and an R2 list, each with --local", () => {
    expect(buildCfCommand({ kind: "r2-put", key: "a/original.wav", file: "C:\\tmp\\x.bin" }, { remote: false }, noEnv)).toEqual([
      "r2", "objects", "put", "a/original.wav", "--bucket-name", "gramophantom-audio", "--file", "C:\\tmp\\x.bin", "--quiet", "--local",
    ]);
    expect(buildCfCommand({ kind: "r2-list", prefix: "a/original.wav" }, { remote: false }, noEnv)).toEqual([
      "r2", "objects", "list", "--bucket-name", "gramophantom-audio", "--prefix", "a/original.wav", "--quiet", "--local",
    ]);
  });

  it("defaults to local", () => {
    expect(buildCfCommand({ kind: "r2-list", prefix: "x" })).toContain("--local");
  });

  it("adds no --local for a remote target, never emits a --remote flag, and needs an explicit remote D1 id", () => {
    const list = buildCfCommand({ kind: "r2-list", prefix: "x" }, { remote: true }, noEnv);
    expect(list).not.toContain("--local");
    expect(list).not.toContain("--remote");
    expect(() => buildCfCommand({ kind: "d1-batch", batch }, { remote: true }, noEnv)).toThrow();
    const d1 = buildCfCommand({ kind: "d1-batch", batch }, { remote: true }, { GP_REMOTE_D1_ID: "uuid" });
    expect(d1).toContain("uuid");
    expect(d1).not.toContain("--local");
  });

  it("refuses a command that is too long for Windows", () => {
    const big = [{ sql: "SELECT ?1", params: ["x".repeat(31_000)] }];
    expect(() => buildCfCommand({ kind: "d1-batch", batch: big }, { remote: false }, noEnv)).toThrow(RangeError);
  });
});

describe("bindStatement", () => {
  it("binds text as ?n, integers as CAST(?n AS INTEGER) and writes NULL for null", () => {
    expect(bindStatement({ sql: "INSERT INTO t (a, b, c, d) VALUES (?, ?, ?, ?)", params: ["x", 7, null, "y"] })).toEqual({
      sql: "INSERT INTO t (a, b, c, d) VALUES (?1, CAST(?2 AS INTEGER), NULL, ?3)",
      params: ["x", "7", "y"],
    });
  });

  it("leaves a question mark inside a quoted SQL string alone", () => {
    expect(bindStatement({ sql: "SELECT '?' AS q, ?", params: ["v"] })).toEqual({ sql: "SELECT '?' AS q, ?1", params: ["v"] });
  });

  it("binds a finite non-integer as REAL, using the shortest text that round-trips", () => {
    expect(bindStatement({ sql: "SELECT ?", params: [1.5] })).toEqual({ sql: "SELECT CAST(?1 AS REAL)", params: ["1.5"] });
    fc.assert(
      fc.property(fc.double({ noNaN: true, noDefaultInfinity: true }).filter((n) => !Number.isInteger(n)), (n) => {
        const bound = bindStatement({ sql: "SELECT ?", params: [n] });
        expect(bound.sql).toBe("SELECT CAST(?1 AS REAL)");
        expect(Number(bound.params[0])).toBe(n);
      }),
      { numRuns: 100 },
    );
  });

  it("binds the publisher's stem upsert with a non-integer duration", () => {
    const params: (string | number | null)[] = [
      "side", "voice", "wav", "side/voice.wav", 10, "a".repeat(64), null, "https://example.org/s",
      "model", "1.0", "{}", null, "published", 188.0719, null, null, null,
    ];
    const bound = bindStatement({ sql: UPSERT_STEM, params });
    expect(bound.sql).toContain("CAST(?12 AS REAL)");
    expect(bound.params[11]).toBe("188.0719");
    expect(bound.params).toHaveLength(params.filter((p) => p !== null).length);
  });

  it("rejects NaN, infinities, unsafe integers and a mismatch between placeholders and parameters", () => {
    for (const n of [NaN, Infinity, -Infinity]) {
      expect(() => bindStatement({ sql: "SELECT ?", params: [n] })).toThrow(RangeError);
    }
    expect(() => bindStatement({ sql: "SELECT ?", params: [Number.MAX_SAFE_INTEGER + 2] })).toThrow(RangeError);
    expect(() => bindStatement({ sql: "SELECT ?, ?", params: ["a"] })).toThrow(RangeError);
    expect(() => bindStatement({ sql: "SELECT ?", params: ["a", "b"] })).toThrow(RangeError);
  });

  it("never puts a data value into the SQL text", () => {
    const value = fc.oneof(fc.string(), fc.integer(), fc.constant(null));
    fc.assert(
      fc.property(fc.array(value, { minLength: 1, maxLength: 12 }), (params) => {
        const sql = `INSERT INTO t VALUES (${params.map(() => "?").join(", ")})`;
        const bound = bindStatement({ sql, params });
        const expected = params
          .map((p, i) => {
            const n = params.slice(0, i).filter((q) => q !== null).length + 1;
            return p === null ? "NULL" : typeof p === "number" ? `CAST(?${n} AS INTEGER)` : `?${n}`;
          })
          .join(", ");
        expect(bound.sql).toBe(`INSERT INTO t VALUES (${expected})`);
        expect(bound.params).toEqual(params.filter((p) => p !== null).map(String));
      }),
      { numRuns: 100 },
    );
  });
});

describe("migrationStatements", () => {
  it("drops comments, makes every CREATE idempotent, and keeps every statement", () => {
    const statements = migrationStatements(migrationSql);
    const creates = (migrationSql.match(/^CREATE /gm) ?? []).length;
    expect(statements).toHaveLength(creates);
    for (const s of statements) {
      expect(s).toMatch(/^CREATE (TABLE|INDEX) IF NOT EXISTS /);
      expect(s).not.toContain("--");
    }
  });
});
