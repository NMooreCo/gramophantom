// Colour-literal scan (shop-redesign R1.1): every colour lives in src/app/styles/tokens.css.
// Any other stylesheet, .ts or .tsx file under src/app/ must read tokens, never spell a colour.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const APP_DIR = join(process.cwd(), "src", "app");

/**
 * Files that still hold colour literals. Empty since task 11.4: every stylesheet reads tokens only.
 */
const KNOWN_LEGACY: string[] = [];
const LEGACY_CEILING = 0;

/** Files allowed to spell colour syntax because they parse or compute colours, not style with them. */
const ALLOWED_MATH: Record<string, string> = {
  "lib/colour.ts": "parses '#rrggbb' and 'rgb(...)' strings for the contrast and colour-vision tests",
};

const NAMED_COLOURS = (
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown " +
  "burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan " +
  "darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid " +
  "darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet " +
  "deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro " +
  "ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki " +
  "lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow " +
  "lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray " +
  "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine " +
  "mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise " +
  "mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab " +
  "orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru " +
  "pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
  "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan " +
  "teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
).split(" ");

const NAMED_RE = new RegExp(`(?<![\\w#.-])(?:${NAMED_COLOURS.join("|")})(?![\\w-])`, "i");
const HEX_RE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\w-])/i;
const FUNC_RE = /(?<![\w-])(?:rgba?|hsla?|oklch|oklab|lch|lab|hwb|color-mix|color)\(/i;

export interface Hit {
  rule: "hex" | "colour-function" | "named-colour";
  text: string;
}

/** Checks one CSS declaration value (the part after the colon). Allowed words never match. */
export function checkValue(value: string): Hit[] {
  const v = value.replace(/url\([^)]*\)/gi, " ").replace(/"[^"]*"|'[^']*'/g, " ");
  const hits: Hit[] = [];
  const hex = HEX_RE.exec(v);
  if (hex !== null) hits.push({ rule: "hex", text: hex[0] });
  const fn = FUNC_RE.exec(v);
  if (fn !== null) hits.push({ rule: "colour-function", text: fn[0] });
  const named = NAMED_RE.exec(v);
  if (named !== null) hits.push({ rule: "named-colour", text: named[0] });
  return hits;
}

const SKIP_PROPS = new Set(["font-family", "font", "content", "animation-name", "will-change", "transition-property"]);

export function scanCss(source: string): Hit[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const hits: Hit[] = [];
  for (const m of css.matchAll(/([\w-]+)\s*:\s*([^;{}]*)(?=[;}])/g)) {
    if (SKIP_PROPS.has(m[1]!.toLowerCase())) continue;
    hits.push(...checkValue(m[2]!));
  }
  return hits;
}

const STRING_OR_COMMENT =
  /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;

function stripComments(source: string): string {
  return source.replace(STRING_OR_COMMENT, (all, str: string | undefined) => (str !== undefined ? all : " "));
}

function stringLiterals(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(STRING_OR_COMMENT)) if (m[1] !== undefined) out.push(m[1].slice(1, -1));
  return out;
}

/** Properties and attributes whose value is a colour (or holds colours), in kebab or camel case. */
const COLOUR_KEYS =
  "fill|stroke|stop-?color|color|background(?:-?color)?|border(?:-?(?:top|right|bottom|left))?(?:-?color)?|outline(?:-?color)?|box-?shadow|text-?shadow|caret-?color|flood-?color|lighting-?color|accent-?color";
const KEYED_RE = new RegExp(`(?<![\\w-])(?:${COLOUR_KEYS})["']?\\s*[=:]\\s*\\{?\\s*(["'\`])((?:\\\\.|(?!\\1)[^\\\\])*)\\1`, "gi");
const STYLE_ATTR_RE = /(?<![\w-])style\s*=\s*(["'])((?:(?!\1)[^\\])*)\1/g;

/** Scans .ts and .tsx source. Hex and colour functions in any string; named colours only where a colour is meant. */
export function scanScript(source: string): Hit[] {
  const code = stripComments(source);
  const hits: Hit[] = [];
  for (const s of stringLiterals(code)) {
    const hex = HEX_RE.exec(s);
    if (hex !== null) hits.push({ rule: "hex", text: hex[0] });
    const fn = FUNC_RE.exec(s);
    if (fn !== null) hits.push({ rule: "colour-function", text: fn[0] });
    // A bare "white" is not flagged: Tone's noise type is "white". Named colours are caught by key below.
  }
  for (const m of code.matchAll(KEYED_RE)) {
    const named = NAMED_RE.exec(m[2]!.replace(/url\([^)]*\)/gi, " "));
    if (named !== null) hits.push({ rule: "named-colour", text: named[0] });
  }
  for (const m of code.matchAll(STYLE_ATTR_RE)) hits.push(...scanCss(`x{${m[2]}}`).filter((h) => h.rule === "named-colour"));
  return hits;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const rel = (p: string): string => relative(APP_DIR, p).split(sep).join("/");

function scanFile(path: string): Hit[] {
  const source = readFileSync(path, "utf8");
  return path.endsWith(".css") ? scanCss(source) : scanScript(source);
}

const FILES = walk(APP_DIR)
  .filter((p) => /\.(css|ts|tsx)$/.test(p) && !p.endsWith(".d.ts"))
  .filter((p) => rel(p) !== "styles/tokens.css")
  .filter((p) => !(rel(p) in ALLOWED_MATH));

describe("colour literals outside tokens.css", () => {
  it("finds the files to scan", () => {
    expect(FILES.length).toBeGreaterThan(10);
    expect(FILES.some((p) => rel(p) === "styles/base.css")).toBe(true);
    expect(FILES.some((p) => rel(p) === "styles/tokens.css")).toBe(false);
  });

  it("no file under src/app spells a colour, apart from the known legacy files", () => {
    const bad: string[] = [];
    for (const p of FILES) {
      if (KNOWN_LEGACY.includes(rel(p))) continue;
      const hits = scanFile(p);
      if (hits.length > 0) bad.push(`${rel(p)}: ${hits.map((h) => `${h.rule} ${h.text}`).join(", ")}`);
    }
    expect(bad).toEqual([]);
  });

  it("every KNOWN_LEGACY entry is a real file that still holds a literal (stale entries fail)", () => {
    for (const entry of KNOWN_LEGACY) {
      const path = FILES.find((p) => rel(p) === entry);
      expect(path, `${entry} is not a scanned file`).toBeDefined();
      expect(scanFile(path as string).length, `${entry} has no literals left: remove it from KNOWN_LEGACY`).toBeGreaterThan(0);
    }
  });

  it("KNOWN_LEGACY is empty", () => {
    expect(LEGACY_CEILING).toBe(0);
    expect(KNOWN_LEGACY).toHaveLength(0);
  });

  it("ALLOWED_MATH files exist and carry a reason", () => {
    for (const [file, reason] of Object.entries(ALLOWED_MATH)) {
      expect(statSync(join(APP_DIR, file)).isFile()).toBe(true);
      expect(reason.length).toBeGreaterThan(10);
    }
  });
});

describe("the scan rules fire on planted strings", () => {
  const rules = (hits: Hit[]) => hits.map((h) => h.rule);

  it.each([
    ["#fff", "hex"],
    ["#1a2b3c", "hex"],
    ["#1a2b3c80", "hex"],
    ["1px solid #abcd", "hex"],
    ["rgb(1, 2, 3)", "colour-function"],
    ["rgba(0 0 0 / 0.5)", "colour-function"],
    ["hsl(10 20% 30%)", "colour-function"],
    ["hsla(10, 20%, 30%, 0.4)", "colour-function"],
    ["oklch(0.7 0.1 200)", "colour-function"],
    ["color-mix(in srgb, red, blue)", "colour-function"],
    ["color(display-p3 1 0 0)", "colour-function"],
    ["Red", "named-colour"],
    ["1px solid rebeccapurple", "named-colour"],
    ["0 0 4px var(--x, gold)", "named-colour"],
  ])("CSS value %s fires", (value, rule) => {
    expect(rules(checkValue(value))).toContain(rule);
  });

  it("CSS declarations fire through scanCss, including custom properties", () => {
    expect(rules(scanCss(".a { color: #fff; }"))).toEqual(["hex"]);
    expect(rules(scanCss(".a { --x: tomato }"))).toEqual(["named-colour"]);
    expect(rules(scanCss(".a { background: rgb(0 0 0); }"))).toEqual(["colour-function"]);
  });

  it.each(["transparent", "currentColor", "inherit", "none", "url(#glow)", "url(data:image/svg+xml,%3Csvg%20fill='%23fff'%3E)", "var(--amber)", "0 0 0 1px var(--ink)"])(
    "allowed CSS value %s does not fire",
    (value) => {
      expect(checkValue(value)).toEqual([]);
    },
  );

  it("does not mistake selectors, class names, ids or token names for colours", () => {
    expect(scanCss(".red:hover, #fade, .tan-card { padding: 0 } a:hover { margin: 0 }")).toEqual([]);
    expect(scanCss(".a { color: var(--glow-red); font-family: Georgia, serif; }")).toEqual([]);
    expect(scanCss("/* color: #fff; */ .a { margin: 0 }")).toEqual([]);
  });

  it("script: hex and colour functions in strings fire", () => {
    expect(rules(scanScript(`const WAVE = "#c9a24a";`))).toContain("hex");
    expect(rules(scanScript("const c = `rgba(0, 0, 0, ${a})`;"))).toContain("colour-function");
    expect(rules(scanScript(`const c = 'hsl(1 2% 3%)';`))).toContain("colour-function");
    expect(rules(scanScript(`const c = "color-mix(in srgb, a, b)";`))).toContain("colour-function");
  });

  it("tsx: fill, stroke, stop-color, color and style attributes fire on named colours", () => {
    expect(rules(scanScript(`<path fill="red" />`))).toContain("named-colour");
    expect(rules(scanScript(`<path stroke={"navy"} />`))).toContain("named-colour");
    expect(rules(scanScript(`<stop stop-color="gold" />`))).toContain("named-colour");
    expect(rules(scanScript(`<stop stopColor="gold" />`))).toContain("named-colour");
    expect(rules(scanScript(`<p color="tomato" />`))).toContain("named-colour");
    expect(rules(scanScript(`<p style={{ color: "white" }} />`))).toContain("named-colour");
    expect(rules(scanScript(`<p style="background: black" />`))).toContain("named-colour");
    expect(rules(scanScript(`<path fill="#fff" />`))).toContain("hex");
    expect(rules(scanScript(`<path fill="rgb(1,2,3)" />`))).toContain("colour-function");
  });

  it("tsx: allowed words and ordinary text do not fire", () => {
    for (const ok of [
      `<path fill="none" stroke="currentColor" />`,
      `<stop stopColor="transparent" />`,
      `<p style={{ color: "inherit" }} />`,
      `<path fill="url(#grad)" />`,
      `<path fill="var(--glow-voice)" />`,
      `const t = "Summon the red crate";`,
      `noise: { type: "white" }`,
      `// fill="red" and #fff in a comment`,
      `/* rgb(1,2,3) */ const n = 1;`,
      `class A { #fade = 1; }`,
    ]) {
      expect(scanScript(ok), ok).toEqual([]);
    }
  });
});
