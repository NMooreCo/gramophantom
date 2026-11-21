// Shared by the three script entry points: flag parsing and the environment they run in.
// The scripts' logic takes a `CliEnv`, so tests can run it with in-memory storage.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { ObjectPort, SqlPort } from "../ports.js";
import { cfObjectPort, cfSqlPort } from "./cf-ports.js";
import { applyMigrations } from "./schema.js";

export interface CliEnv {
  db: SqlPort;
  bucket: ObjectPort;
  /** The file's text, or `null` when it cannot be read. */
  readText(file: string): Promise<string | null>;
  /** The file's bytes, or `null` when it cannot be read. */
  readBytes(file: string): Promise<Uint8Array | null>;
  writeText(file: string, text: string): Promise<void>;
  now(): number;
  out(line: string): void;
  err(line: string): void;
}

export interface Flags {
  remote: boolean;
  withdrawMissing: boolean;
  positionals: string[];
}

/** Parses `--remote` and `--withdraw-missing`. Anything else is an error. */
export function parseFlags(argv: string[]): Flags | { error: string } {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      options: {
        remote: { type: "boolean", default: false },
        "withdraw-missing": { type: "boolean", default: false },
      },
      allowPositionals: true,
      strict: true,
    });
    return {
      remote: values.remote === true,
      withdrawMissing: values["withdraw-missing"] === true,
      positionals,
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "bad arguments" };
  }
}

async function readOrNull(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch {
    return null;
  }
}

/** The real environment: the `cf` CLI for D1 and R2 (local unless `remote`), the real clock and console. */
export function createCliEnv(remote: boolean): CliEnv {
  const target = { remote };
  return {
    db: cfSqlPort(target),
    bucket: cfObjectPort(target),
    async readText(file) {
      const b = await readOrNull(file);
      return b === null ? null : b.toString("utf8");
    },
    async readBytes(file) {
      const b = await readOrNull(file);
      return b === null ? null : new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    },
    async writeText(file, text) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text, "utf8");
    },
    now: () => Date.now(),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  };
}

/** True when the module at `url` is the script Node was started with, not an import. */
export function isEntryPoint(url: string): boolean {
  const entry = process.argv[1];
  return entry !== undefined && path.resolve(entry) === path.resolve(fileURLToPath(url));
}

/** Runs a script's `run` with the real environment. Local scripts create the schema first. */
export async function main(run: (argv: string[], env: CliEnv) => Promise<number>): Promise<void> {
  const argv = process.argv.slice(2);
  const flags = parseFlags(argv);
  if ("error" in flags) {
    console.error(flags.error);
    process.exitCode = 1;
    return;
  }
  const env = createCliEnv(flags.remote);
  try {
    if (!flags.remote) await applyMigrations(env.db);
    process.exitCode = await run(argv, env);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}
