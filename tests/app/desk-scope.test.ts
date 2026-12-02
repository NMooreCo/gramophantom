// mixing-desk task 9.4 (Requirements 16.2, 16.3, 16.6, 17.1): the desk stays inside its scope.
// Git is used only to list files. Nothing under src/rights, tests/rights or src/worker changes, the four
// Frozen_Reference files still match frozen-manifest.json, the manifest and goldens are not modified, and the
// spec's property tests are P99..P111, one file each, all under tests/app/.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const DIR = "tests/app/engine/frozen";
const FROZEN_FILES = ["bounceFrozen.ts", "stemBounceFrozen.ts", "guestProvenanceFrozen.ts", "guestBounceFrozen.ts"];
const OUT_OF_SCOPE = ["src/rights/", "tests/rights/", "src/worker/"];
// Exemption for the song-sharing spec (.kiro/specs/song-sharing).
const SONG_SHARING_EXEMPT = ["src/worker/routes/songs.ts", "src/worker/routes/songLimits.ts", "src/worker/routes/api.ts"];

interface Manifest {
  commit: string;
  files: Record<string, string>;
}
const manifest = JSON.parse(readFileSync(`${DIR}/frozen-manifest.json`, "utf8")) as Manifest;

const git = (args: string[]): string => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
const lines = (s: string): string[] => s.split(/\r?\n/).filter((l) => l.length > 0);

const tracked = lines(git(["diff", "--name-only", manifest.commit]));
const untracked = lines(git(["ls-files", "--others", "--exclude-standard"]));
const changed = [...new Set([...tracked, ...untracked])];

const modified = new Set(
  lines(git(["diff", "--name-status", manifest.commit]))
    .map((l) => l.split("\t"))
    .filter(([status]) => status !== undefined && !status.startsWith("A"))
    .map((parts) => parts[parts.length - 1] as string),
);

const textHash = (path: string): string => createHash("sha256").update(readFileSync(path, "utf8").replace(/\r\n/g, "\n")).digest("hex");

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".venv") || e.name === ".git") continue;
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

describe("mixing desk scope guard", () => {
  it("the base commit is a full hash", () => {
    expect(manifest.commit).toMatch(/^[0-9a-f]{40}$/);
  });

  it("no changed or untracked path is under src/rights/, tests/rights/ or src/worker/", () => {
    const offenders = changed.filter(
      (p) =>
        !SONG_SHARING_EXEMPT.includes(p.replace(/\\/g, "/")) &&
        OUT_OF_SCOPE.some((prefix) => p.replace(/\\/g, "/").startsWith(prefix)),
    );
    expect(offenders, `out-of-scope paths: ${offenders.join(", ")}`).toEqual([]);
  });

  it("the four Frozen_Reference files still hash to frozen-manifest.json", () => {
    for (const file of FROZEN_FILES) {
      expect(textHash(`${DIR}/${file}`), `${file} differs from frozen-manifest.json`).toBe(manifest.files[file]);
    }
  });

  it("frozen-manifest.json and bounce-goldens.json are not modified (added or untracked is fine)", () => {
    const named = [`${DIR}/frozen-manifest.json`, `${DIR}/bounce-goldens.json`].filter((p) => modified.has(p));
    expect(named, `modified: ${named.join(", ")}`).toEqual([]);
  });

  it("property tests P99 to P111 are each one tests/app/P<N>-<slug>.property.test.ts, and none sits elsewhere", () => {
    const re = /(?:^|\/)P(\d+)-[a-z0-9-]+\.property\.test\.ts$/;
    const found: { n: number; path: string }[] = [];
    for (const root of ["tests", "src", "scripts", "pipeline"]) {
      for (const path of walk(root)) {
        const m = re.exec(path);
        if (m) found.push({ n: Number(m[1]), path });
      }
    }
    const inRange = found.filter((f) => f.n >= 99 && f.n <= 111);
    const elsewhere = inRange.filter((f) => !new RegExp(`^tests/app/P${f.n}-[a-z0-9-]+\\.property\\.test\\.ts$`).test(f.path));
    expect(elsewhere.map((f) => f.path), "P99..P111 files outside tests/app/").toEqual([]);
    const counts = new Map<number, string[]>();
    for (const f of inRange) counts.set(f.n, [...(counts.get(f.n) ?? []), f.path]);
    const problems: string[] = [];
    for (let n = 99; n <= 111; n++) {
      const paths = counts.get(n) ?? [];
      if (paths.length !== 1) problems.push(`P${n}: ${paths.length} files ${paths.join(", ")}`);
    }
    expect(problems).toEqual([]);
    expect(inRange).toHaveLength(13);
  });
});
