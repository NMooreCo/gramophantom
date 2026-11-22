// SqlPort and ObjectPort over the `cf` CLI. Node only.
//
// `cf` is started without a shell: the `cf` package's bin script runs under `process.execPath`,
// so there is no `.cmd` shim and no PowerShell quoting. Every argument is built in one function,
// `buildCfCommand`. Local is the default: `--local` is added unless the target is remote.
//
// `cf d1 raw` binds text parameters only. So no data value ever goes into SQL text:
//   - a string is bound as `?n`
//   - an integer is bound as its text and converted in the SQL, `CAST(?n AS INTEGER)`
//   - a finite non-integer is bound as its text and converted, `CAST(?n AS REAL)`
//   - a null is written as the fixed keyword `NULL`
// This code creates no Cloudflare resource and never deploys.

import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ObjectPort, SqlPort, SqlRow, SqlStatement, SqlValue } from "../ports.js";

/** The Worker name in `cloudflare.config.ts`. A test keeps this equal to the config. */
export const WORKER_NAME = "gramophantom";
/** The D1 binding name in `cloudflare.config.ts`. A test keeps this equal to the config. */
export const D1_BINDING = "DB";

/**
 * The local D1 identifier `cf dev` binds `DB` to: binding name, hyphen, Worker name.
 * One identifier serves every local call, because local state is keyed by it.
 * `GP_LOCAL_D1_ID` overrides it. No id goes into `cloudflare.config.ts` until launch.
 */
export function localD1Id(env: Record<string, string | undefined>): string {
  const override = env.GP_LOCAL_D1_ID;
  return override !== undefined && override !== "" ? override : `${D1_BINDING}-${WORKER_NAME}`;
}
export const LOCAL_D1_ID: string = localD1Id(process.env);

/** The local R2 bucket name, as in the tooling notes. `GP_LOCAL_R2_BUCKET` overrides it. */
export const LOCAL_R2_BUCKET: string =
  process.env.GP_LOCAL_R2_BUCKET !== undefined && process.env.GP_LOCAL_R2_BUCKET !== ""
    ? process.env.GP_LOCAL_R2_BUCKET
    : "gramophantom-audio";

export interface Target {
  /** `false` (the default everywhere) means every `cf` call carries `--local`. */
  remote: boolean;
}

export type CfJob =
  | { kind: "d1-batch"; batch: { sql: string; params: string[] }[] }
  | { kind: "r2-put"; key: string; file: string }
  | { kind: "r2-list"; prefix: string };

/** Largest argument list (characters) sent to `cf` in one call. Windows allows about 32,000. */
export const MAX_COMMAND_CHARS = 30_000;

/** The one place every `cf` argument is built. Returns the arguments after the `cf` bin script. */
export function buildCfCommand(job: CfJob, target: Target = { remote: false }, env = process.env): string[] {
  let args: string[];
  switch (job.kind) {
    case "d1-batch": {
      const id = target.remote ? env.GP_REMOTE_D1_ID : localD1Id(env);
      if (id === undefined || id === "") throw new Error("remote D1 id not set (GP_REMOTE_D1_ID)");
      args = ["d1", "raw", id, "--batch", JSON.stringify(job.batch), "--quiet"];
      break;
    }
    case "r2-put":
      args = ["r2", "objects", "put", job.key, "--bucket-name", LOCAL_R2_BUCKET, "--file", job.file, "--quiet"];
      break;
    case "r2-list":
      args = ["r2", "objects", "list", "--bucket-name", LOCAL_R2_BUCKET, "--prefix", job.prefix, "--quiet"];
      break;
  }
  if (!target.remote) args.push("--local");
  const size = args.reduce((n, a) => n + a.length + 1, 0);
  if (size > MAX_COMMAND_CHARS) throw new RangeError(`cf command is ${size} characters, over ${MAX_COMMAND_CHARS}`);
  return args;
}

/**
 * Rewrites anonymous `?` placeholders for `cf d1 raw`'s text-only parameters.
 * Text stays `?n`, an integer becomes `CAST(?n AS INTEGER)`, a non-integer becomes
 * `CAST(?n AS REAL)`, a null becomes `NULL`.
 */
export function bindStatement(statement: SqlStatement): { sql: string; params: string[] } {
  const params: string[] = [];
  let out = "";
  let next = 0;
  let inQuote = false;
  for (const ch of statement.sql) {
    if (ch === "'") inQuote = !inQuote;
    if (ch !== "?" || inQuote) {
      out += ch;
      continue;
    }
    if (next >= statement.params.length) throw new RangeError("more placeholders than parameters");
    const value: SqlValue = statement.params[next++] as SqlValue;
    if (value === null) {
      out += "NULL";
    } else if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new RangeError("only finite numbers can be bound");
      if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
        throw new RangeError("only safe integers can be bound as integers");
      }
      // String(value) is the shortest text that parses back to the same double, and SQLite
      // rounds text to REAL correctly, so a REAL round-trips exactly.
      params.push(String(value));
      out += Number.isInteger(value) ? `CAST(?${params.length} AS INTEGER)` : `CAST(?${params.length} AS REAL)`;
    } else if (typeof value === "string") {
      params.push(value);
      out += `?${params.length}`;
    } else {
      throw new TypeError("unsupported parameter type");
    }
  }
  if (next !== statement.params.length) throw new RangeError("more parameters than placeholders");
  return { sql: out, params };
}

function cfBinPath(): string {
  const require = createRequire(import.meta.url);
  const pkgPath = require.resolve("cf/package.json");
  const pkg = require("cf/package.json") as { bin: string | Record<string, string> };
  const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin.cf;
  if (bin === undefined) throw new Error("cf package has no bin entry");
  return path.resolve(path.dirname(pkgPath), bin);
}

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

function runCf(args: string[]): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cfBinPath(), ...args], {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => out.push(c));
    child.stderr.on("data", (c: Buffer) => err.push(c));
    child.on("error", reject);
    child.on("close", (code) =>
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      }),
    );
  });
}

function failure(what: string, r: RunResult): Error {
  const text = (r.stderr + r.stdout).replace(/[\u2800-\u28ff]/g, "").replace(/\s+/g, " ").trim();
  return new Error(`${what} failed (exit ${r.code}): ${text.slice(0, 500)}`);
}

/** The JSON array in `cf` output, which starts at the first line that begins with `[`. */
function parseJsonArray(stdout: string, what: string): unknown[] {
  const start = stdout.search(/^\[/m);
  if (start === -1) throw new Error(`${what}: no JSON in cf output`);
  const parsed: unknown = JSON.parse(stdout.slice(start));
  if (!Array.isArray(parsed)) throw new Error(`${what}: cf output is not an array`);
  return parsed;
}

function rowsOf(result: unknown): SqlRow[] {
  const r = result as { success?: unknown; results?: { columns?: unknown; rows?: unknown } };
  if (r.success !== true) throw new Error("D1 statement did not succeed");
  const columns = r.results?.columns;
  const rows = r.results?.rows;
  if (!Array.isArray(columns) || !Array.isArray(rows)) return [];
  return rows.map((row: unknown[]) => {
    const obj: SqlRow = {};
    columns.forEach((c, i) => {
      obj[String(c)] = row[i];
    });
    return obj;
  });
}

export function cfSqlPort(target: Target = { remote: false }): SqlPort {
  async function runBatch(statements: SqlStatement[]): Promise<SqlRow[][]> {
    if (statements.length === 0) return [];
    const args = buildCfCommand({ kind: "d1-batch", batch: statements.map(bindStatement) }, target);
    const r = await runCf(args);
    if (r.code !== 0) throw failure("cf d1 raw", r);
    const results = parseJsonArray(r.stdout, "cf d1 raw");
    if (results.length !== statements.length) throw new Error("cf d1 raw: wrong number of results");
    return results.map(rowsOf);
  }
  return {
    async run(sql, params = []) {
      await runBatch([{ sql, params }]);
    },
    async all(sql, params = []) {
      const [rows] = await runBatch([{ sql, params }]);
      return rows ?? [];
    },
    async batch(statements) {
      await runBatch(statements);
    },
  };
}

export function cfObjectPort(target: Target = { remote: false }): ObjectPort {
  return {
    async put(key, bytes) {
      const dir = await mkdtemp(path.join(tmpdir(), "gp-put-"));
      const file = path.join(dir, "object.bin");
      try {
        await writeFile(file, bytes);
        const r = await runCf(buildCfCommand({ kind: "r2-put", key, file }, target));
        if (r.code !== 0) throw failure("cf r2 objects put", r);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    async head(key) {
      const r = await runCf(buildCfCommand({ kind: "r2-list", prefix: key }, target));
      if (r.code !== 0) throw failure("cf r2 objects list", r);
      const items = parseJsonArray(r.stdout, "cf r2 objects list") as { key?: unknown; size?: unknown }[];
      const found = items.find((i) => i.key === key);
      return found === undefined || typeof found.size !== "number" ? null : { size: found.size };
    },
    async get() {
      // `cf r2 objects get` has no output-file option and prints progress text on standard
      // output beside the bytes, so raw bytes cannot be read back reliably. No script needs it.
      throw new Error("ObjectPort.get is not supported over the cf CLI");
    },
  };
}
