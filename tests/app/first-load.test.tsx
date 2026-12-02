// first-load: the route frames and fallback, the route prefetch, the Patch bar's own class names, the font
// preloads, the per-chunk sizes and the measurement helpers.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { createElement, Suspense } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { chunkSizes } from "../../scripts/check-bundle";
import { clsOf, median } from "../../scripts/first-load-check";
import { FACTORY_PRESETS } from "../../src/app/audio/factoryPresets.js";
import { libraryOf } from "../../src/app/audio/patchLibrary.js";
import {
  RECORD_WAIT,
  ROUTE_FAILED,
  RouteBoundary,
  RouteFailed,
  RouteWait,
  SEANCE_WAIT,
} from "../../src/app/components/ScreenFrame.js";
import { lazyOnce } from "../../src/app/lib/lazyOnce.js";
import { lazyScreen } from "../../src/app/lib/lazyScreen.js";
import { parseHash, songHash } from "../../src/app/lib/route.js";
import { prefetchRoute } from "../../src/app/lib/routeChunks.js";
import type { RouteChunk } from "../../src/app/lib/routeChunks.js";
import { PatchBar } from "../../src/app/screens/SeanceTable/PatchBar.js";
import { SeanceFrame } from "../../src/app/screens/SeanceTable/SeanceTable.js";
import { TurntableFrame } from "../../src/app/screens/Turntable/Turntable.js";
import { FIRST_VIEWPORT_FONTS } from "../../src/app/styles/firstViewportFonts.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p: string): string => readFileSync(join(root, p), "utf8");
const noComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");
const selectors = (css: string): string[] =>
  [...noComments(css).matchAll(/([^{}@;]+)\{/g)].flatMap((m) => (m[1] as string).split(",").map((s) => s.trim())).filter((s) => s !== "" && !s.startsWith("media"));

describe("route frames (R2)", () => {
  it("the record fallback is the Turntable's own loading frame, plus the route-wait marker", () => {
    const wait = renderToStaticMarkup(createElement(RouteWait, { route: "record", backTo: "#/" }));
    const loading = renderToStaticMarkup(createElement(TurntableFrame, { view: { kind: "loading" }, onRetry: () => {}, deck: () => null }));
    expect(wait.replace(' route-wait"', '"')).toBe(loading);
    expect(wait).toContain(`role="status">${RECORD_WAIT}</p>`);
  });

  it("the séance fallback is the Séance table's own loading frame, plus the route-wait marker", () => {
    const wait = renderToStaticMarkup(createElement(RouteWait, { route: "seance", backTo: "#/record/r1" }));
    const loading = renderToStaticMarkup(createElement(SeanceFrame, { view: { kind: "loading" }, backTo: "#/record/r1", onRetry: () => {}, table: () => null }));
    expect(wait.replace(' route-wait"', '"')).toBe(loading);
    expect(wait).toContain(`role="status">${SEANCE_WAIT}</p>`);
  });

  it("a failed chunk shows the frame with the message and Try again", () => {
    const html = renderToStaticMarkup(createElement(RouteFailed, { route: "record", backTo: "#/", onRetry: () => {} }));
    expect(html).toContain('role="alert"');
    expect(html).toContain(ROUTE_FAILED);
    expect(html).toContain(">Try again</button>");
    expect(html).toContain('class="floor-head"');
  });

  it("the boundary shows the failure frame for a screen and nothing for the export sheet", () => {
    expect(RouteBoundary.getDerivedStateFromError()).toEqual({ failed: true });
    const screen = new RouteBoundary({ route: "seance", backTo: "#/record/r1", children: null });
    screen.state = { failed: true };
    expect(renderToStaticMarkup(screen.render() as never)).toContain(ROUTE_FAILED);
    const sheet = new RouteBoundary({ route: "export", backTo: "#/record/r1", children: null });
    sheet.state = { failed: true };
    expect(sheet.render()).toBeNull();
  });

  it("the frame's rules live in frame.css and are gone from the screens' files", () => {
    const frame = selectors(read("src/app/components/frame.css"));
    for (const s of [".screen:focus", ".sr-only", ".back-link", ".tt-main", ".st-top", ".seance .tt-main"]) expect(frame).toContain(s);
    const tt = selectors(read("src/app/screens/Turntable/turntable.css"));
    const st = selectors(read("src/app/screens/SeanceTable/seance.css"));
    for (const s of [".screen:focus", ".sr-only", ".back-link", ".tt-main"]) expect(tt).not.toContain(s);
    for (const s of [".st-top", ".seance .tt-main"]) expect(st).not.toContain(s);
  });
});

describe("route chunks (R1, R3)", () => {
  it("App.tsx imports none of the three screens statically", () => {
    const app = read("src/app/App.tsx");
    for (const screen of ["Turntable/Turntable", "SeanceTable/SeanceTable", "ExportSheet/ExportSheet", "SongPage/SongPage"]) {
      expect(app).not.toMatch(new RegExp(`^import[^;]*screens/${screen}`, "m"));
    }
  });

  it("the Song page is its own lazy chunk, shown by a #/song/<id> route and framed like the record screen", () => {
    expect(read("src/app/lib/routeChunks.ts")).toMatch(/loadSongPage = lazyOnce\(\(\) => import\("\.\.\/screens\/SongPage\/SongPage\.js"\)\)/);
    const app = read("src/app/App.tsx");
    expect(app).toContain("lazyScreen(loadSongPage, (m) => m.SongPage)");
    expect(app).toMatch(/baseRoute\.screen === "song"[\s\S]*<SongPage key=\{baseRoute\.id\} id=\{baseRoute\.id\} \/>/);
    expect(app).toMatch(/route="record" backTo=\{FLOOR_HASH\}[\s\S]*<SongPage/);
  });

  it("a song route is a screen that takes focus on arrival; a malformed song id is the shop floor", () => {
    const id = "AbC-_123AbC-_123";
    expect(parseHash(songHash(id))).toEqual({ screen: "song", id });
    // App moves focus when onRecord or `where` changes; both differ for a song route.
    for (const bad of ["#/song/short", "#/song/", "#/song/AbC-_123AbC-_12!", "#/song/%E0%A4%A", `#/song/${id}/x`]) {
      expect(parseHash(bad)).toEqual({ screen: "floor" });
    }
  });

  it("a prefetch calls the route's loader and swallows its failure", async () => {
    const failed = vi.fn(() => Promise.reject(new Error("offline")));
    const fine = vi.fn(() => Promise.resolve({}));
    const loaders: Record<RouteChunk, () => Promise<unknown>> = { record: failed, seance: fine, export: fine };
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      prefetchRoute("record", loaders);
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      process.off("unhandledRejection", unhandled);
    }
    expect(failed).toHaveBeenCalledTimes(1);
    expect(fine).not.toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe("lazyScreen (R3.6)", () => {
  it("renders a screen whose chunk has loaded at once, with no Suspense fallback", async () => {
    const load = lazyOnce(() => Promise.resolve({ Hello: ({ name }: { name: string }) => createElement("p", null, `Hello ${name}`) }));
    await load();
    const Screen = lazyScreen(load, (m) => m.Hello);
    const html = renderToStaticMarkup(createElement(Suspense, { fallback: createElement("i", null, "wait") }, createElement(Screen, { name: "Bessie" })));
    expect(html).toBe("<p>Hello Bessie</p>");
  });

  it("goes through React.lazy, and so the fallback, while the chunk has not loaded", () => {
    const load = lazyOnce(() => new Promise<{ Hello: () => null }>(() => {}));
    const Screen = lazyScreen(load, (m) => m.Hello);
    const html = renderToStaticMarkup(createElement(Suspense, { fallback: createElement("i", null, "wait") }, createElement(Screen, {})));
    expect(html).toContain("wait");
  });
});

describe("Patch bar class names (R6)", () => {
  const preset = FACTORY_PRESETS[0];
  const mine = { id: "user-1", factory: false, patch: { name: "Mine", engine: preset!.patch.engine, schemaVersion: 1, params: { ...preset!.patch.params } } } as const;

  it("renders only patchbar classes, never a pb class", () => {
    for (const entry of [mine, libraryOf([])[0]!]) {
      const html = renderToStaticMarkup(
        createElement(PatchBar, { entry, userEntries: [mine], scenes: [], onLibraryChange: () => {}, announce: () => {}, onMutate: () => {}, onAudition: () => "played" as never }),
      );
      const classes = [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => (m[1] as string).split(/\s+/));
      expect(classes.length).toBeGreaterThan(0);
      for (const c of classes) expect(c.startsWith("patchbar")).toBe(true);
    }
  });

  it("patchbar.css styles only .patchbar selectors and padbank.css none of them", () => {
    const patch = selectors(read("src/app/screens/SeanceTable/patchbar.css"));
    expect(patch.length).toBeGreaterThan(0);
    for (const s of patch) expect(s.startsWith(".patchbar")).toBe(true);
    for (const s of selectors(read("src/app/screens/SeanceTable/padbank.css"))) expect(s.includes(".patchbar")).toBe(false);
  });
});

describe("fonts (R5)", () => {
  const fontsCss = read("src/app/styles/fonts.css");
  const imported = [...noComments(fontsCss).matchAll(/@import\s+"([^"]+)"/g)].map((m) => {
    const spec = m[1] as string;
    return spec.startsWith(".") ? join("src/app/styles", spec) : join("node_modules", spec);
  });
  const sheets = [fontsCss, ...imported.map(read)];
  const faces = sheets.flatMap((css) => [...noComments(css).matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1] as string));

  it("every @font-face the App ships has font-display: swap", () => {
    expect(faces.length).toBeGreaterThanOrEqual(7);
    for (const face of faces) expect(face).toMatch(/font-display:\s*swap/);
  });

  it("every preloaded file is one an @font-face rule uses", () => {
    expect(FIRST_VIEWPORT_FONTS.length).toBeGreaterThan(0);
    for (const file of FIRST_VIEWPORT_FONTS) expect(faces.some((f) => f.includes(`/${file}`))).toBe(true);
  });

  it("preloads exactly the two Bodoni Moda files that draw the hero heading", () => {
    expect([...FIRST_VIEWPORT_FONTS].sort()).toEqual(["bodoni-moda-latin-wght-italic.woff2", "bodoni-moda-latin-wght-normal.woff2"]);
  });
});

describe("check:bundle sizes (R4.1, R4.4)", () => {
  it("reports raw and default-level gzip bytes per chunk, sorted, with the entry marked", () => {
    const files = { "assets/b.js": "console.log('b');".repeat(50), "assets/a.js": "var a=1;" };
    const sizes = chunkSizes(files, ["assets/a.js"]);
    expect(sizes.map((s) => s.file)).toEqual(["assets/a.js", "assets/b.js"]);
    expect(sizes[1]).toEqual({ file: "assets/b.js", raw: files["assets/b.js"].length, gzip: gzipSync(Buffer.from(files["assets/b.js"])).length, entry: false });
    expect(sizes[0]?.entry).toBe(true);
  });
});

describe("first-load-check helpers (R7.3)", () => {
  it("CLS is the largest session window: gaps over 1 s or windows over 5 s start a new one", () => {
    expect(clsOf([])).toBe(0);
    expect(clsOf([{ t: 0, v: 0.1 }, { t: 500, v: 0.1 }])).toBeCloseTo(0.2);
    expect(clsOf([{ t: 0, v: 0.1 }, { t: 1600, v: 0.05 }])).toBeCloseTo(0.1);
    const steady = Array.from({ length: 12 }, (_, i) => ({ t: i * 900, v: 0.01 }));
    expect(clsOf(steady)).toBeCloseTo(0.06);
  });

  it("median of odd and even counts, ignoring non-numbers", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([Number.NaN, 5])).toBe(5);
    expect(Number.isNaN(median([]))).toBe(true);
  });
});
