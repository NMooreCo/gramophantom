/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findViolations } from "./purity-helper";

const files = [
  ...readdirSync("src/app/audio")
    .filter((f) => f.endsWith(".ts"))
    .map((f) => `src/app/audio/${f}`),
  ...["types", "ranges", "detune", "sampler", "theremin", "musicBox", "parlourOrgan", "etherPad", "uprightBass", "index"].map(
    (f) => `src/app/audio/synthParams/${f}.ts`,
  ),
  "src/app/audio/variation.ts",
  "src/app/lib/keyboardNotes.ts",
  "src/app/lib/exportSheet.ts",
  "src/app/lib/fileName.ts",
  "src/app/lib/glow.ts",
  "src/app/lib/chips.ts",
  "src/app/lib/sleeve.ts",
  "src/app/lib/countdown.ts",
  "src/app/lib/featured.ts",
  "src/app/lib/whyFree.ts",
  "src/app/lib/colour.ts",
  "src/app/lib/announce.ts",
  "src/app/lib/sceneLabel.ts",
  "src/app/lib/trackGlow.ts",
  "src/app/lib/shortName.ts",
  "src/app/lib/guideFlag.ts",
  "src/app/lib/storageKeys.ts",
  "src/app/lib/hearIntent.ts",
  "src/app/screens/SeanceTable/padPointerDrag.ts",
];

describe("purity of the pure shop modules", () => {
  it("finds the files to check", () => {
    expect(files.length).toBeGreaterThan(2);
  });

  it.each(files)("%s reports no violations", (f) => {
    expect(findViolations(f, readFileSync(f, "utf8"))).toEqual([]);
  });
});

const F = "src/app/audio/chop.ts";

describe("planted sources", () => {
  const apiCases: Array<[string, string]> = [
    ["Date.now", "export const t = Date.now();"],
    ["new Date()", "export const d = new Date();"],
    ["performance", "export const p = performance.now();"],
    ["setTimeout", "setTimeout(() => {}, 1);"],
    ["setInterval", "setInterval(() => {}, 1);"],
    ["requestAnimationFrame", "requestAnimationFrame(() => {});"],
    ["queueMicrotask", "queueMicrotask(() => {});"],
    ["Math.random", "export const r = Math.random();"],
    ["crypto", "export const u = crypto.randomUUID();"],
    ["document", "export const e = document.body;"],
    ["window", "export const w = window.innerWidth;"],
    ["navigator", "export const n = navigator.userAgent;"],
    ["localStorage", "localStorage.setItem('a', 'b');"],
    ["sessionStorage", "sessionStorage.clear();"],
    ["fetch", "export const x = fetch('/a');"],
    ["XMLHttpRequest", "export const x = new XMLHttpRequest();"],
    ["WebSocket", "export const s = new WebSocket('wss://a');"],
    ["AudioContext", "export const c = new AudioContext();"],
    ["OfflineAudioContext", "export const c = new OfflineAudioContext(1, 1, 8000);"],
    ["BaseAudioContext", "export type C = BaseAudioContext;"],
    ["AudioWorkletNode", "export const a = AudioWorkletNode;"],
    ["AudioBuffer", "export type B = AudioBuffer;"],
    ["fs", "export const z = fs.readFileSync('a');"],
  ];

  it.each(apiCases)("flags forbidden API %s", (api, source) => {
    expect(findViolations(F, source)).toContain(`${F}: forbidden API "${api}"`);
  });

  const importCases: Array<[string, string]> = [
    ["../../rights/index.js", 'import { evaluate } from "../../rights/index.js";'],
    ["../../catalog/importer.js", 'import { x } from "../../catalog/importer.js";'],
    ["../../worker/index.js", 'import { x } from "../../worker/index.js";'],
    ["tone", 'import * as Tone from "tone";'],
    ["node:fs", 'import { readFileSync } from "node:fs";'],
    ["../api/index.js", 'import { fetchThing } from "../api/index.js";'],
    ["../lib/text.js", 'import { t } from "../lib/text.js";'],
  ];

  it.each(importCases)("flags forbidden import %s", (spec, source) => {
    expect(findViolations(F, source)).toContain(`${F}: forbidden import "${spec}"`);
  });

  it("flags dynamic imports", () => {
    expect(findViolations(F, 'const m = import("tone");')).toContain(
      `${F}: forbidden import "tone"`,
    );
  });

  it("allows type imports from the api, sibling pure modules and seance", () => {
    const src = [
      'import type { StemInfo } from "../api/index.js";',
      'import { a } from "./grid.js";',
      'import { ribbonLabel } from "../lib/seance.js";',
    ].join("\n");
    expect(findViolations(F, src)).toEqual([]);
    expect(
      findViolations("src/app/lib/exportSheet.ts", 'import { r } from "./seance.js";'),
    ).toEqual([]);
  });

  it("ignores comments and literals", () => {
    const src = [
      "// uses the DOM, window and Web Audio",
      "/* Math.random() fetch AudioContext */",
      'export const a = "Date.now() document";',
      "export const b = `window ${1 + 1} navigator`;",
      "export const c = 'setTimeout';",
    ].join("\n");
    expect(findViolations(F, src)).toEqual([]);
  });

  it("still scans code inside template expressions", () => {
    expect(findViolations(F, "export const a = `x ${Math.random()}`;")).toContain(
      `${F}: forbidden API "Math.random"`,
    );
  });

  it("does not flag look-alike identifiers", () => {
    expect(findViolations(F, "export const windowed = 1; export const dateNow = new Date(5);")).toEqual([]);
  });
});
