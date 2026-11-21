// Tests for the three script entry points, run with in-memory storage and no `cf` process.

import { describe, expect, it } from "vitest";
import launchCatalog from "../../../data/catalog/launch-catalog.json?raw";
import type { CliEnv } from "../../../src/catalog/cli/common.ts";
import { parseFlags } from "../../../src/catalog/cli/common.ts";
import { bindStatement } from "../../../src/catalog/cli/cf-ports.ts";
import { runImport } from "../../../src/catalog/cli/import.ts";
import { runPublish } from "../../../src/catalog/cli/publish.ts";
import { QUEUE_PATH, runQueue } from "../../../src/catalog/cli/queue.ts";
import type { SqlRow, SqlStatement, SqlValue } from "../../../src/catalog/ports.ts";

const NOW = Date.UTC(2026, 10, 21, 12);

interface Harness {
  env: CliEnv;
  out: string[];
  err: string[];
  groups: SqlStatement[][];
  written: Map<string, string>;
}

function harness(opts: { files?: Record<string, string>; sides?: SqlRow[]; now?: number } = {}): Harness {
  const out: string[] = [];
  const err: string[] = [];
  const groups: SqlStatement[][] = [];
  const written = new Map<string, string>();
  const files = opts.files ?? {};
  const env: CliEnv = {
    db: {
      async run() {},
      async all(sql: string) {
        return sql.startsWith("SELECT * FROM sides") ? (opts.sides ?? []) : [];
      },
      async batch(statements) {
        groups.push(statements);
      },
    },
    bucket: {
      async put() {},
      async head() {
        return null;
      },
      async get() {
        return null;
      },
    },
    readText: async (f) => files[f] ?? null,
    readBytes: async () => null,
    writeText: async (f, t) => {
      written.set(f, t);
    },
    now: () => opts.now ?? NOW,
    out: (l) => out.push(l),
    err: (l) => err.push(l),
  };
  return { env, out, err, groups, written };
}

const CATALOG_PATH = "data/catalog/launch-catalog.json";

describe("parseFlags", () => {
  it("defaults to local with no withdraw", () => {
    expect(parseFlags([])).toEqual({ remote: false, withdrawMissing: false, positionals: [] });
  });

  it("parses --remote and --withdraw-missing and keeps positionals", () => {
    expect(parseFlags(["a.json", "--remote", "--withdraw-missing"])).toEqual({
      remote: true,
      withdrawMissing: true,
      positionals: ["a.json"],
    });
  });

  it("reports an unknown flag", () => {
    expect("error" in parseFlags(["--nope"])).toBe(true);
  });
});

describe("catalog:import", () => {
  it("imports the launch catalog and prints counts, exit 0", async () => {
    const h = harness({ files: { [CATALOG_PATH]: launchCatalog } });
    expect(await runImport([CATALOG_PATH], h.env)).toBe(0);
    expect(h.out.join("\n")).toMatch(/inserted \d+, updated 0, unchanged 0, withdrawn 0, cleared \d+, locked \d+/);
    expect(h.groups.length).toBeGreaterThan(0);
  });

  it("exits 1 on a JSON syntax error and writes nothing", async () => {
    const h = harness({ files: { [CATALOG_PATH]: "{ not json" } });
    expect(await runImport([CATALOG_PATH], h.env)).toBe(1);
    expect(h.groups).toEqual([]);
  });

  it("exits 1 on a validation error and writes nothing", async () => {
    const h = harness({ files: { [CATALOG_PATH]: JSON.stringify({ format: "wrong", discs: [] }) } });
    expect(await runImport([CATALOG_PATH], h.env)).toBe(1);
    expect(h.groups).toEqual([]);
    expect(h.err.join("\n")).toContain("Nothing was written");
  });

  it("exits 1 when the file cannot be read", async () => {
    const h = harness();
    expect(await runImport([CATALOG_PATH], h.env)).toBe(1);
  });

  it("exits 1 when the clock gives no date", async () => {
    const h = harness({ files: { [CATALOG_PATH]: launchCatalog }, now: Number.NaN });
    expect(await runImport([CATALOG_PATH], h.env)).toBe(1);
    expect(h.groups).toEqual([]);
  });

  it("blocks a withdraw without --withdraw-missing, and allows it with the flag", async () => {
    const ghost: SqlRow = { id: "ghost-side", withdrawn: 0 };
    const blocked = harness({ files: { [CATALOG_PATH]: launchCatalog }, sides: [ghost] });
    expect(await runImport([CATALOG_PATH], blocked.env)).toBe(1);
    expect(blocked.groups).toEqual([]);
    expect(blocked.err.join("\n")).toContain("ghost-side");

    const allowed = harness({ files: { [CATALOG_PATH]: launchCatalog }, sides: [ghost] });
    expect(await runImport([CATALOG_PATH, "--withdraw-missing"], allowed.env)).toBe(0);
    expect(allowed.out.join("\n")).toContain("withdrawn 1");
  });

  it("never puts a data value into the SQL text of any statement it sends", async () => {
    const h = harness({ files: { [CATALOG_PATH]: launchCatalog } });
    await runImport([CATALOG_PATH], h.env);
    let checked = 0;
    for (const statement of h.groups.flat()) {
      const bound = bindStatement(statement);
      for (const p of statement.params as SqlValue[]) {
        if (typeof p === "string" && p.length >= 8) {
          expect(bound.sql).not.toContain(p);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
});

describe("catalog:publish", () => {
  const MANIFEST = "pipeline/manifest.json";
  const file = {
    side: "no-such-side",
    kind: "voice",
    format: "wav",
    path: "pipeline/work/x/voice.wav",
    sha256: "0".repeat(64),
    bytes: 3,
    kbps: null,
    sourceUrl: "https://adp.library.ucsb.edu/",
    model: "m",
    version: "1",
    settings: {},
    quality: null,
    status: "published",
  };

  it("exits 1 when a file is refused, and prints its reason", async () => {
    const h = harness({ files: { [MANIFEST]: JSON.stringify({ format: "gramophantom-manifest/1", files: [file] }) } });
    expect(await runPublish([MANIFEST], h.env)).toBe(1);
    expect(h.err.join("\n")).toContain("refused no-such-side voice");
  });

  it("exits 1 when the whole manifest is refused", async () => {
    const h = harness({ files: { [MANIFEST]: JSON.stringify({ format: "other", files: [] }) } });
    expect(await runPublish([MANIFEST], h.env)).toBe(1);
  });

  it("exits 1 with no manifest argument or an unreadable manifest", async () => {
    const h = harness();
    expect(await runPublish([], h.env)).toBe(1);
    expect(await runPublish([MANIFEST], h.env)).toBe(1);
  });

  it("exits 0 when nothing is refused", async () => {
    const h = harness({ files: { [MANIFEST]: JSON.stringify({ format: "gramophantom-manifest/1", files: [] }) } });
    expect(await runPublish([MANIFEST], h.env)).toBe(0);
  });
});

describe("catalog:queue", () => {
  it("writes pipeline/queue.json with the queue format and no timestamp", async () => {
    const h = harness();
    expect(await runQueue([], h.env)).toBe(0);
    const text = h.written.get(QUEUE_PATH);
    expect(text).toBe('{\n  "format": "gramophantom-queue/1",\n  "separate": [],\n  "transcripts": []\n}\n');
  });

  it("exits 1 when the clock gives no date", async () => {
    const h = harness({ now: Number.NaN });
    expect(await runQueue([], h.env)).toBe(1);
    expect(h.written.size).toBe(0);
  });
});
