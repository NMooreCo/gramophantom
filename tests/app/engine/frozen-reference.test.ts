// mixing-desk task 1.1 (R6.8, R6.9): the Frozen_Reference is unchanged, and its output is unchanged.
//  - manifest test: each frozen file's SHA-256 equals frozen-manifest.json.
//  - golden test: the frozen code's output on the fixture Projects equals bounce-goldens.json. It also fails when a
//    live module the frozen code imports (bounceSchedule, stemPartition, level.peakGuard, wav.writeWav, the master
//    chain, the drum kit, the synth parts) changes what it writes.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { digestOf, firstDifferingBlockOffset, runFrozenFixtures } from "./frozenRun.js";
import type { FileDigest, FrozenOutput } from "./frozenRun.js";

const DIR = "tests/app/engine/frozen";
const FROZEN_FILES = ["bounceFrozen.ts", "stemBounceFrozen.ts", "guestProvenanceFrozen.ts", "guestBounceFrozen.ts"];

interface Manifest {
  commit: string;
  files: Record<string, string>;
}
interface Golden extends FileDigest {
  project: string;
  file: string;
}
interface Goldens {
  blockBytes: number;
  entries: Golden[];
}

const manifest = JSON.parse(readFileSync(`${DIR}/frozen-manifest.json`, "utf8")) as Manifest;
const goldens = JSON.parse(readFileSync(`${DIR}/bounce-goldens.json`, "utf8")) as Goldens;

// Hashed with CRLF read as LF, as scripts/capture-bounce-goldens.ts hashed them.
const textHash = (path: string): string => createHash("sha256").update(readFileSync(path, "utf8").replace(/\r\n/g, "\n")).digest("hex");

describe("Frozen_Reference manifest", () => {
  it("names a full commit hash and exactly the four frozen files", () => {
    expect(manifest.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(Object.keys(manifest.files).sort()).toEqual([...FROZEN_FILES].sort());
  });

  it.each(FROZEN_FILES)("%s hashes to the manifest value", (file) => {
    expect(textHash(`${DIR}/${file}`), `${file} differs from frozen-manifest.json (commit ${manifest.commit})`).toBe(manifest.files[file]);
  });
});

describe("Frozen_Reference goldens", () => {
  let outputs: FrozenOutput[] = [];
  beforeAll(async () => {
    outputs = await runFrozenFixtures();
  }, 300_000);

  it("covers the full Bounce, every Scene, every Stem file and every Provenance_File", () => {
    const files = new Set(goldens.entries.map((e) => e.file));
    expect(files.has("bounce.wav")).toBe(true);
    expect(files.has("provenance.txt")).toBe(true);
    expect(goldens.entries.some((e) => e.file.startsWith("stem-"))).toBe(true);
    expect(goldens.entries.some((e) => e.project.startsWith("scene-"))).toBe(true);
  });

  it("writes exactly the golden files, with the same bytes, for every fixture Project", () => {
    const problems: string[] = [];
    const key = (project: string, file: string): string => `${project}/${file}`;
    const actual = new Map(outputs.map((o) => [key(o.project, o.file), digestOf(o.bytes)]));
    for (const g of goldens.entries) {
      const a = actual.get(key(g.project, g.file));
      if (a === undefined) {
        problems.push(`${g.file} (Project ${g.project}): no longer written`);
      } else if (a.sha256 !== g.sha256) {
        const at = firstDifferingBlockOffset(g, a);
        problems.push(`${g.file} (Project ${g.project}): first differing byte offset is in the ${goldens.blockBytes}-byte block starting at ${at}, ${g.bytes} bytes expected, ${a.bytes} written`);
      }
      actual.delete(key(g.project, g.file));
    }
    for (const k of actual.keys()) problems.push(`${k}: written but not in bounce-goldens.json`);
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
