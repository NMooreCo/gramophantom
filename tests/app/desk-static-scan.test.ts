// Mixing desk static scans (task 9.1). Pure file reads; git is only asked to list files.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..", "..");
const rel = (abs: string): string => path.relative(ROOT, abs).split(path.sep).join("/");
const abs = (r: string): string => path.join(ROOT, ...r.split("/"));

const manifest = JSON.parse(
  readFileSync(abs("tests/app/engine/frozen/frozen-manifest.json"), "utf8"),
) as { commit: string };

const git = (args: string[]): string[] =>
  execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");

const SCOPES = ["src/app/audio/", "src/app/engine/", "src/app/screens/"];
const SOURCE = /\.(ts|tsx)$/;

function changedFiles(): string[] {
  const all = new Set([
    ...git(["diff", "--name-only", manifest.commit]),
    ...git(["ls-files", "--others", "--exclude-standard"]),
  ]);
  return [...all]
    .filter((f) => SCOPES.some((s) => f.startsWith(s)) && SOURCE.test(f))
    .filter((f) => existsSync(abs(f)))
    .sort();
}

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .split(/\r?\n/)
    .map((l) => l.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");
}

const read = (r: string): string => stripComments(readFileSync(abs(r), "utf8"));

interface Edge {
  spec: string;
  dynamic: boolean;
  typeOnly: boolean;
  template: boolean;
}

function edgesOf(src: string): Edge[] {
  const out: Edge[] = [];
  const add = (spec: string, dynamic: boolean, typeOnly: boolean, template: boolean): void => {
    out.push({ spec, dynamic, typeOnly, template });
  };
  // import x from "y" / import "y" / export ... from "y" (may span lines)
  const staticRe = /\b(import|export)\s+(type\s+)?(?:[^"'`;]*?\sfrom\s+)?["']([^"']+)["']/g;
  for (const m of src.matchAll(staticRe)) {
    const whole = m[0];
    if (m[1] === "export" && !/\sfrom\s/.test(whole)) continue;
    add(m[3] ?? "", false, m[2] !== undefined, false);
  }
  for (const m of src.matchAll(/\b(?:import|require)\s*\(\s*(["'])([^"']+)\1\s*\)/g)) {
    add(m[2] ?? "", m[0].startsWith("import"), false, false);
  }
  for (const m of src.matchAll(/\b(import|require)\s*\(\s*`([^`]*)`\s*\)/g)) {
    add(m[2] ?? "", m[1] === "import", false, true);
  }
  return out;
}

const EXTS = ["", ".ts", ".tsx", ".css", "/index.ts", "/index.tsx"];

function resolveSpec(fromRel: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const base = path.resolve(path.dirname(abs(fromRel)), spec);
  const noJs = base.replace(/\.js$/, "");
  for (const cand of [base, noJs]) {
    for (const e of EXTS) {
      const p = cand + e;
      if (existsSync(p) && statSync(p).isFile()) return rel(p);
    }
  }
  return rel(noJs); // unresolved: keep the intended location for prefix checks
}

const DESK_AUDIO = [
  "deskModel", "panLaw", "roomImpulse", "mixParams", "mixSchema",
  "deskText", "deskKeys", "mixTracks", "meterMath", "level", "wav",
].map((n) => `src/app/audio/${n}.ts`);

const SM = "src/app/screens/SeanceTable";
const DESK_UI = [
  `${SM}/MixPanel.tsx`, `${SM}/MixStrip.tsx`, `${SM}/DeskSlider.tsx`,
  `${SM}/PeakMeter.tsx`, `${SM}/DeskResetConfirm.tsx`, `${SM}/useDesk.ts`,
];
const DESK_ENGINE = [
  "src/app/engine/deskGraph.ts", "src/app/engine/deskOffline.ts",
  "src/app/engine/meterClock.ts", "src/app/engine/roomCache.ts",
];

describe("desk static scans", () => {
  it("lists the files this spec added or edited", () => {
    const files = changedFiles();
    expect(files).toContain("src/app/audio/deskModel.ts");
    expect(files).toContain(`${SM}/MixPanel.tsx`);
  });

  it("(1) nothing this spec touched imports from src/rights/", () => {
    const bad: string[] = [];
    for (const f of changedFiles()) {
      for (const e of edgesOf(read(f))) {
        const target = resolveSpec(f, e.spec);
        const hit =
          (target !== null && (target + "/").startsWith("src/rights/")) ||
          (e.template && /(^|\/)rights(\/|$)/.test(e.spec)) ||
          /(^|[/])src\/rights(\/|$)/.test(e.spec);
        if (hit) bad.push(`${f} -> ${e.spec}`);
      }
    }
    expect(bad, `imports into src/rights/: ${bad.join("; ")}`).toEqual([]);
  });

  it("(2) desk Audio_Modules import only from src/app/audio/", () => {
    const bad: string[] = [];
    for (const f of DESK_AUDIO) {
      expect(existsSync(abs(f)), `${f} exists`).toBe(true);
      for (const e of edgesOf(read(f))) {
        const target = resolveSpec(f, e.spec);
        if (target === null || e.template || !target.startsWith("src/app/audio/")) {
          bad.push(`${f} -> ${e.spec}`);
        }
      }
    }
    expect(bad, `imports outside src/app/audio/: ${bad.join("; ")}`).toEqual([]);
  });

  it("(3) the entry chunk's static import graph reaches no desk file", () => {
    const desk = new Set(
      [...DESK_UI, ...DESK_ENGINE, `${SM}/mixpanel.css`].map((p) => p),
    );
    const parent = new Map<string, string>();
    const start = "src/app/main.tsx";
    const queue = [start];
    const seen = new Set([start]);
    const reached: string[] = [];
    while (queue.length > 0) {
      const cur = queue.shift() as string;
      if (desk.has(cur)) {
        const chain: string[] = [cur];
        let p = parent.get(cur);
        while (p !== undefined) {
          chain.unshift(p);
          p = parent.get(p);
        }
        reached.push(chain.join(" -> "));
        continue;
      }
      if (!existsSync(abs(cur)) || !/\.(ts|tsx)$/.test(cur)) continue;
      for (const e of edgesOf(read(cur))) {
        if (e.dynamic || e.typeOnly) continue;
        const t = resolveSpec(cur, e.spec);
        if (t === null || seen.has(t)) continue;
        seen.add(t);
        parent.set(t, cur);
        queue.push(t);
      }
    }
    expect(seen.size).toBeGreaterThan(5);
    expect(reached, `desk file in entry graph: ${reached.join("; ")}`).toEqual([]);
  });

  it("(4) desk modules make no network calls and do not import the API client", () => {
    const files = [...DESK_AUDIO, ...DESK_ENGINE, ...DESK_UI];
    const tokens = [/\bfetch\s*\(/, /XMLHttpRequest/, /navigator\s*\.\s*sendBeacon/, /\bWebSocket\b/];
    const bad: string[] = [];
    for (const f of files) {
      expect(existsSync(abs(f)), `${f} exists`).toBe(true);
      const src = read(f);
      for (const t of tokens) if (t.test(src)) bad.push(`${f}: ${t.source}`);
      for (const e of edgesOf(src)) {
        const target = resolveSpec(f, e.spec);
        if (target !== null && (target + "/").startsWith("src/app/api/")) {
          bad.push(`${f} -> ${e.spec}`);
        }
      }
    }
    expect(bad, `network use: ${bad.join("; ")}`).toEqual([]);
  });
});
