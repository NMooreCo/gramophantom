// mixing-desk task 9.2 (Requirements 12.2, 12.14, 14.8, 17.7): the desk stylesheets and components spell no
// duration outside the var(--dur-*) tokens and no colour outside tokens.css. Each failure names file and line.
// The broad colour test is tests/app/build/colour-literals.test.ts; this one adds the desk files and durations.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "src", "app", "screens", "SeanceTable");
const DESK_FILES = [
  "mixpanel.css",
  "bounceDialog.css",
  "MixPanel.tsx",
  "MixStrip.tsx",
  "DeskSlider.tsx",
  "PeakMeter.tsx",
  "DeskResetConfirm.tsx",
  "BounceDialog.tsx",
];

export interface Finding {
  line: number;
  rule: "duration" | "hex" | "colour-function" | "named-colour";
  text: string;
}

const NAMED = (
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood " +
  "cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod " +
  "darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon " +
  "darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray " +
  "dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green " +
  "greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon " +
  "lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon " +
  "lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen " +
  "magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue " +
  "mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy " +
  "oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip " +
  "peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
  "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal " +
  "thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
).split(" ");

const NAMED_RE = new RegExp(`(?<![\\w#.-])(?:${NAMED.join("|")})(?![\\w-])`, "i");
const HEX_RE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\w-])/i;
const FUNC_RE = /(?<![\w-])(?:rgba?|hsla?|oklch|oklab|lch|lab|hwb|color-mix|color)\(/i;
const DURATION_RE = /(?<![\w.-])\d*\.?\d+(?:ms|s)(?![\w%-])/i;

/** Replaces comments with spaces of the same newlines so line numbers survive. */
function blank(source: string, css: boolean): string {
  const re = css ? /\/\*[\s\S]*?\*\//g : /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
  return source.replace(re, (all, str: string | undefined) => (str !== undefined ? all : all.replace(/[^\n]/g, " ")));
}

const lineOf = (text: string, index: number): number => text.slice(0, index).split("\n").length;

function colourHits(value: string, line: number, out: Finding[], named: boolean): void {
  const v = value.replace(/url\([^)]*\)/gi, " ");
  const hex = HEX_RE.exec(v);
  if (hex) out.push({ line, rule: "hex", text: hex[0] });
  const fn = FUNC_RE.exec(v);
  if (fn) out.push({ line, rule: "colour-function", text: fn[0] });
  const nm = named ? NAMED_RE.exec(v) : null;
  if (nm) out.push({ line, rule: "named-colour", text: nm[0] });
}

const TIMING_PROP = /(?<![\w-])((?:transition|animation)(?:-?(?:duration|delay))?)["']?\s*[:=]\s*([^;}\n]*)/gi;
const COLOUR_KEYS =
  "fill|stroke|stop-?color|color|background(?:-?color)?|border(?:-?(?:top|right|bottom|left))?(?:-?color)?|outline(?:-?color)?|box-?shadow|text-?shadow|caret-?color";
const KEYED_RE = new RegExp(`(?<![\\w-])(?:${COLOUR_KEYS})["']?\\s*[=:]\\s*\\{?\\s*(["'\`])((?:\\\\.|(?!\\1)[^\\\\])*)\\1`, "gi");

/** Scans a stylesheet: durations in transition and animation declarations, colours in every declaration. */
export function scanCssSource(source: string): Finding[] {
  const css = blank(source, true);
  const out: Finding[] = [];
  for (const m of css.matchAll(/([\w-]+)\s*:\s*([^;{}]*)(?=[;}])/g)) {
    const prop = m[1]!.toLowerCase();
    const line = lineOf(css, m.index!);
    const value = m[2]!;
    if (/^(transition|animation)(-duration|-delay)?$/.test(prop)) {
      const d = DURATION_RE.exec(value.replace(/var\([^)]*\)/gi, " "));
      if (d) out.push({ line, rule: "duration", text: d[0] });
    }
    if (!["font-family", "font", "content", "animation-name", "will-change", "transition-property"].includes(prop)) {
      colourHits(value.replace(/"[^"]*"|'[^']*'/g, " "), line, out, true);
    }
  }
  return out;
}

/**
 * Scans .ts/.tsx source for style props and CSSProperties objects only. Durations count only after a
 * transition/animation key (so KEY_RUN_MS = 600 is never flagged); colours are hex and colour functions in any
 * string, plus named colours under a colour key.
 */
export function scanScriptSource(source: string): Finding[] {
  const code = blank(source, false);
  const out: Finding[] = [];
  for (const m of code.matchAll(TIMING_PROP)) {
    const line = lineOf(code, m.index!);
    const value = m[2]!.replace(/var\([^)]*\)/gi, " ");
    const d = DURATION_RE.exec(value);
    if (d) out.push({ line, rule: "duration", text: d[0] });
    else if (/duration|delay/i.test(m[1]!) && /^\s*\{?\s*\d/.test(value)) out.push({ line, rule: "duration", text: value.trim() });
  }
  for (const m of code.matchAll(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`)/g)) {
    colourHits(m[1]!.slice(1, -1), lineOf(code, m.index!), out, false);
  }
  for (const m of code.matchAll(KEYED_RE)) {
    const nm = NAMED_RE.exec(m[2]!.replace(/url\([^)]*\)/gi, " "));
    if (nm) out.push({ line: lineOf(code, m.index!), rule: "named-colour", text: nm[0] });
  }
  return out;
}

const scanFile = (name: string): Finding[] => {
  const source = readFileSync(join(DIR, name), "utf8");
  return name.endsWith(".css") ? scanCssSource(source) : scanScriptSource(source);
};

describe("desk duration and colour literals", () => {
  for (const name of DESK_FILES) {
    it(`${name} has no duration or colour literal`, () => {
      const path = `src/app/screens/SeanceTable/${name}`;
      expect(scanFile(name).map((f) => `${path}:${f.line} ${f.rule} ${f.text}`)).toEqual([]);
    });
  }
});

describe("the scanner fails when it should", () => {
  it("reports a duration and a colour in CSS", () => {
    const hits = scanCssSource(".a {\n  transition: left 120ms;\n  color: #fff;\n}\n");
    expect(hits).toEqual([
      { line: 2, rule: "duration", text: "120ms" },
      { line: 3, rule: "hex", text: "#fff" },
    ]);
  });

  it("accepts tokens and the allowed colour words", () => {
    expect(scanCssSource(".a { transition: left var(--dur-flash) linear; color: currentColor; background: transparent; border-color: inherit }")).toEqual([]);
    expect(scanCssSource(".a { animation: x 1.5s ease; color: rgb(0 0 0); }").map((f) => f.rule)).toEqual(["duration", "colour-function"]);
  });

  it("flags style objects but not JS timing constants", () => {
    const bad = `const s = { transition: "left 120ms", color: "#fff" };`;
    expect(scanScriptSource(bad).map((f) => f.rule)).toEqual(["duration", "hex"]);
    expect(scanScriptSource(`<p style={{ transitionDuration: 200 }} />`).map((f) => f.rule)).toEqual(["duration"]);
    expect(scanScriptSource(`<p style={{ color: "red" }} />`).map((f) => f.rule)).toEqual(["named-colour"]);
    expect(scanScriptSource(`const KEY_RUN_MS = 600; const ARIA_METER_MS = 1000; const t = "wait 2s";`)).toEqual([]);
    expect(scanScriptSource(`<p style={{ transition: "left var(--dur-flash)" }} />`)).toEqual([]);
  });
});
