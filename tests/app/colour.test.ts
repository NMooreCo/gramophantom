// Colour, type, spacing and motion tests for src/app/styles/tokens.css (shop-redesign task 6.4).
// Validates: Requirements 1.3, 1.4, 1.8, 1.9, 1.10, 1.11
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  deltaE76,
  parseColour,
  simulate,
  type Deficiency,
} from "../../src/app/lib/colour";

const css = readFileSync(resolve(__dirname, "../../src/app/styles/tokens.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

const tokens = new Map<string, string>();
for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) tokens.set(m[1]!, m[2]!.trim());

function value(name: string, seen = new Set<string>()): string {
  const raw = tokens.get(name);
  if (raw === undefined) throw new Error(`Token ${name} is not defined`);
  const ref = /^var\((--[a-z0-9-]+)\)$/i.exec(raw);
  if (ref === null) return raw;
  if (seen.has(name)) throw new Error(`Token cycle at ${name}`);
  seen.add(name);
  return value(ref[1]!, seen);
}

const SURFACES = ["--surface-1", "--surface-2"] as const;
const ALL_SURFACES = ["--ink", "--surface-1", "--surface-2", "--surface-3"] as const;
const INSTRUMENTS = [
  "piano",
  "cornet",
  "tuba",
  "guitar",
  "banjo",
  "clarinet",
  "violin",
  "bass-saxophone",
] as const;
const FIXED_GLOWS = [
  "--glow-voice",
  "--glow-band",
  "--glow-reference",
  ...INSTRUMENTS.map((i) => `--glow-instrument-${i}`),
];
const FALLBACK_GLOWS = Array.from({ length: 8 }, (_, i) => `--glow-fallback-${i}`);

describe("text contrast (4.5:1 normal text)", () => {
  const pairs: [string, string][] = [];
  for (const bg of ALL_SURFACES) {
    pairs.push(["--parchment", bg], ["--parchment-dim", bg], ["--amber", bg]);
  }
  for (const bg of SURFACES) pairs.push(["--oxblood-text", bg]);
  pairs.push(["--amber-ink", "--amber"], ["--parchment", "--oxblood"]);
  it.each(pairs)("%s on %s", (fg, bg) => {
    expect(contrastRatio(value(fg), value(bg))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("non-text contrast (3:1 icons, focus, boundaries)", () => {
  it.each(ALL_SURFACES)("amber focus ring and boundaries on %s", (bg) => {
    expect(contrastRatio(value("--amber"), value(bg))).toBeGreaterThanOrEqual(3);
  });
  it.each(ALL_SURFACES)("parchment-dim boundaries on %s", (bg) => {
    expect(contrastRatio(value("--parchment-dim"), value(bg))).toBeGreaterThanOrEqual(3);
  });
  it.each(SURFACES)("oxblood-text warning icon on %s", (bg) => {
    expect(contrastRatio(value("--oxblood-text"), value(bg))).toBeGreaterThanOrEqual(3);
  });
});

describe("glows against surfaces (3:1)", () => {
  for (const g of [...FIXED_GLOWS, ...FALLBACK_GLOWS]) {
    for (const s of SURFACES) {
      it(`${g} on ${s}`, () => {
        expect(contrastRatio(value(g), value(s))).toBeGreaterThanOrEqual(3);
      });
    }
  }
});

describe("glows under colour-vision deficiency (ΔE76 >= 10)", () => {
  const names = ["--glow-voice", "--glow-band", ...INSTRUMENTS.map((i) => `--glow-instrument-${i}`)];
  const kinds: Deficiency[] = ["protan", "deutan", "tritan"];
  it("has 10 glows and 45 pairs", () => {
    expect(names).toHaveLength(10);
    expect((names.length * (names.length - 1)) / 2).toBe(45);
  });
  for (const kind of kinds) {
    it(`every pair stays distinguishable under ${kind}`, () => {
      const failures: string[] = [];
      for (let i = 0; i < names.length; i++) {
        for (let j = i + 1; j < names.length; j++) {
          const a = simulate(parseColour(value(names[i]!)), kind);
          const b = simulate(parseColour(value(names[j]!)), kind);
          const d = deltaE76(a, b);
          if (d < 10) failures.push(`${names[i]} / ${names[j]}: ${d.toFixed(1)}`);
        }
      }
      expect(failures).toEqual([]);
    });
  }
});

function px(raw: string): number {
  const m = /^(-?[0-9.]+)(px|rem)$/.exec(raw.trim());
  if (m === null) throw new Error(`Not a px or rem length: ${raw}`);
  return m[2] === "rem" ? Number(m[1]) * 16 : Number(m[1]);
}

describe("type", () => {
  it("body font size is 16 to 18 px", () => {
    const size = px(value("--text-body"));
    expect(size).toBeGreaterThanOrEqual(16);
    expect(size).toBeLessThanOrEqual(18);
  });
  it("body line height is at least 1.5", () => {
    expect(Number(value("--line-body"))).toBeGreaterThanOrEqual(1.5);
  });
});

describe("spacing and size tokens", () => {
  const names = [...tokens.keys()].filter((n) => /^--(space|radius)-/.test(n) || n === "--miniplayer-h");
  it("finds the tokens", () => {
    expect(names.length).toBeGreaterThan(0);
  });
  it.each(names)("%s is a multiple of 8px", (n) => {
    expect(px(value(n)) % 8).toBe(0);
  });
});

describe("motion tokens", () => {
  const names = [...tokens.keys()].filter((n) => n.startsWith("--dur-"));
  it("finds the tokens", () => {
    expect(names.length).toBeGreaterThan(0);
  });
  it.each(names)("%s is 100 to 1200 ms", (n) => {
    const m = /^([0-9.]+)(ms|s)$/.exec(value(n));
    expect(m).not.toBeNull();
    const ms = m![2] === "s" ? Number(m![1]) * 1000 : Number(m![1]);
    expect(ms).toBeGreaterThanOrEqual(100);
    expect(ms).toBeLessThanOrEqual(1200);
  });
});

// Look v2 tokens
describe("Look v2 contrast", () => {
  const CRATES = ["blues", "hot-jazz", "dance-band", "old-time", "stage-and-parlor", "default"].map((c) => `--crate-${c}`);
  it.each(CRATES)("label lettering on %s is 4.5:1", (crate) => {
    expect(contrastRatio(value("--label-text"), value(crate))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(ALL_SURFACES)("muted text and the control edge hold on %s", (bg) => {
    for (const fg of ["--parchment-2", "--parchment-3", "--parchment-dim", "--parchment-faint"]) {
      expect(contrastRatio(value(fg), value(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(value("--line-control"), value(bg))).toBeGreaterThanOrEqual(3);
  });
  it.each([
    ["--parchment", "--oxblood"],
    ["--amber-ink", "--amber-hi"],
    ["--withheld-text", "--withheld-ground"],
    ["--parchment-dim", "--withheld-ground"],
    ["--roll-ink", "--roll-paper"],
    ["--roll-number", "--roll-paper"],
    ["--roll-number-now", "--roll-paper"],
    ["--amber-hi", "--ink"],
    ["--glow-voice-pale", "--surface-1"],
    // lettering on a punched hole (melodic roll step number, pad-step key letter)
    ["--roll-paper", "--roll-hole"],
    ["--amber", "--roll-hole"],
  ])("%s on %s is 4.5:1", (fg, bg) => {
    expect(contrastRatio(value(fg), value(bg))).toBeGreaterThanOrEqual(4.5);
  });
  it("the empty-hole edge (--roll-hole-off) reads against the roll paper (3:1)", () => {
    const m = /rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\)/.exec(value("--roll-hole-off"));
    expect(m).not.toBeNull();
    const a = Number(m![4]);
    const paper = parseColour(value("--roll-paper"));
    const under = [paper.r, paper.g, paper.b];
    const blend = [1, 2, 3].map((i) => Math.round(Number(m![i]) * a + under[i - 1]! * (1 - a)));
    const hex = `#${blend.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    expect(contrastRatio(hex, value("--roll-paper"))).toBeGreaterThanOrEqual(3);
  });
  it("the punched hole reads against the roll paper (3:1)", () => {
    expect(contrastRatio(value("--roll-hole"), value("--roll-paper"))).toBeGreaterThanOrEqual(3);
  });
});
