// first-load check (first-load spec, Requirement 5). Measures the shop floor's first load from the built
// output in the installed Edge (playwright-core, channel "msedge"), with Fast 3G-like throttling and a 4x CPU
// slowdown, at 1280 x 800 and 360 x 780.
//
//   npm run build
//   npx tsx scripts/first-load-check.ts --label baseline     (before the first-load changes)
//   npx tsx scripts/first-load-check.ts --label after        (after them)
//
// How it serves the page: the built assets in .cloudflare/output/v1/workers/default/assets are served by a
// small in-process HTTP server on 127.0.0.1 (gzip for text files, as the Worker's asset server compresses
// them), and /api/*, /audio/* and /mcp are passed through to the running Dev_Server at http://localhost:5173,
// so the page reads the Dev_Server's catalog and audio. The server lives only while this script runs. The
// Dev_Server is never started here: if it does not answer, the script stops with exit code 2.
//
// It writes only .kiro/specs/first-load/checks/: results.json (one key per label, other labels kept),
// summary.md (rebuilt from results.json) and screenshots. Every request to another origin is aborted.
// Exit code: 0 every check passed; 1 a check failed or could not run; 2 the Dev_Server is not reachable.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, CDPSession, Page } from "playwright-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = join(ROOT, ".cloudflare", "output", "v1", "workers", "default", "assets");
const DEV_ORIGIN = "http://localhost:5173";
/** Where results go: .kiro/specs/first-load/checks/, or the folder given with --out (steady-floor writes its own). */
export const FIRST_LOAD_DIR = (() => {
  const i = process.argv.indexOf("--out");
  const out = i >= 0 ? process.argv[i + 1] : undefined;
  return out !== undefined ? resolve(ROOT, out) : join(ROOT, ".kiro", "specs", "first-load", "checks");
})();

export const SIZES = [
  { width: 1280, height: 800 },
  { width: 360, height: 780 },
] as const;
type Size = { width: number; height: number };

/** Fast 3G-like: about 1.6 Mbps down, 750 kbps up, 150 ms round trip. Throughputs are bytes per second. */
export const NETWORK = { offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8 } as const;
export const CPU_SLOWDOWN = 4;
/** The page is idle once no request has been open for this long after the load event. */
const IDLE_MS = 1000;
const IDLE_TIMEOUT_MS = 120_000;
/** The needle drop: time from the click on Play to the audio element's "playing" event, after the audio has loaded. */
export const NEEDLE_LIMIT_MS = 50;
/** After a prefetch, the click on a record card shows its title within this time (unthrottled; 124 ms at baseline). */
export const CLICK_LIMIT_MS = 400;
/** steady-floor R3: the shop floor's CLS must stay under this at both sizes, for the "after" label. */
export const CLS_LIMIT = 0.05;
/** Shifts at or below this value are listed as noise, not as findings. */
export const SHIFT_FLOOR = 0.001;

const argValue = (name: string): string | undefined => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const LABEL = argValue("--label") ?? "after";
const RUNS = Math.max(1, Number(argValue("--runs") ?? "3") || 3);
/** --dry: measure and print, but write no file (for diagnosis). */
const DRY = process.argv.includes("--dry");

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const label = (s: Size): string => `${s.width}x${s.height}`;

// ---------------------------------------------------------------------------
// Pure helpers (exported for tests)

export interface Shift {
  t: number;
  v: number;
}

/** Cumulative Layout Shift as the browser reports it: the largest session window (gaps under 1 s, at most 5 s long). */
export function clsOf(shifts: readonly Shift[]): number {
  let max = 0;
  let current = 0;
  let start = -Infinity;
  let last = -Infinity;
  for (const s of [...shifts].sort((a, b) => a.t - b.t)) {
    if (s.t - last > 1000 || s.t - start > 5000) {
      current = 0;
      start = s.t;
    }
    current += s.v;
    last = s.t;
    if (current > max) max = current;
  }
  return max;
}

/** The middle value; the mean of the two middle values for an even count; NaN for none. */
export function median(values: readonly number[]): number {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return Number.NaN;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? (v[mid] as number) : ((v[mid - 1] as number) + (v[mid] as number)) / 2;
}

// ---------------------------------------------------------------------------
// The local server for the built output

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};
const COMPRESS = new Set([".html", ".js", ".css", ".json", ".svg", ".txt"]);
const PROXIED = /^\/(api|audio)\/|^\/mcp(\/|$)/;

function proxy(req: IncomingMessage, res: ServerResponse): void {
  const target = new URL(req.url ?? "/", DEV_ORIGIN);
  const headers = { ...req.headers, host: target.host };
  const out = httpRequest(target, { method: req.method, headers }, (answer) => {
    res.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(res);
  });
  out.on("error", () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.pipe(out);
}

function serveStatic(req: IncomingMessage, res: ServerResponse, gz: Map<string, Buffer>): void {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  let file = normalize(join(ASSETS, path));
  if (!file.startsWith(ASSETS + sep) && file !== ASSETS) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    // Single-page app: any path that is not a file gets index.html, as the Worker's asset config does.
    if (extname(path) !== "") {
      res.writeHead(404);
      res.end();
      return;
    }
    file = join(ASSETS, "index.html");
  }
  const ext = extname(file);
  const type = TYPES[ext] ?? "application/octet-stream";
  const accepts = String(req.headers["accept-encoding"] ?? "").includes("gzip");
  if (COMPRESS.has(ext) && accepts) {
    let body = gz.get(file);
    if (body === undefined) {
      body = gzipSync(readFileSync(file), { level: 9 });
      gz.set(file, body);
    }
    res.writeHead(200, { "content-type": type, "content-encoding": "gzip", "content-length": body.length, "cache-control": "no-store" });
    res.end(body);
    return;
  }
  const body = readFileSync(file);
  res.writeHead(200, { "content-type": type, "content-length": body.length, "cache-control": "no-store" });
  res.end(body);
}

async function startServer(): Promise<{ server: Server; origin: string }> {
  const gz = new Map<string, Buffer>();
  const server = createServer((req, res) => {
    if (PROXIED.test(req.url ?? "")) proxy(req, res);
    else serveStatic(req, res, gz);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { server, origin: `http://127.0.0.1:${port}` };
}

// ---------------------------------------------------------------------------
// Browser helpers

const OBSERVERS = `(() => {
  const fl = { lcp: 0, lcpEl: "", lcpSize: 0, shifts: [], audios: [], clickAt: 0, playingAt: 0, sawWait: false };
  window.__fl = fl;
  const describe = (el) => {
    if (!el || !el.tagName) return "";
    const cls = typeof el.className === "string" && el.className.trim() !== "" ? "." + el.className.trim().split(/\\s+/).join(".") : "";
    return el.tagName.toLowerCase() + cls;
  };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) { fl.lcp = e.startTime; fl.lcpEl = describe(e.element); fl.lcpSize = e.size; }
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.hadRecentInput) continue;
        const box = (r) => (r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null);
        const sources = (e.sources || []).map((s) => ({ node: describe(s.node) || (s.node ? s.node.nodeName.toLowerCase() : ""), from: box(s.previousRect), to: box(s.currentRect) }));
        fl.shifts.push({ t: e.startTime, v: e.value, nodes: sources.map((s) => s.node).slice(0, 3), sources });
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch (e) {}
  const NativeAudio = window.Audio;
  const Wrapped = function (...args) {
    const el = new NativeAudio(...args);
    fl.audios.push(el);
    el.addEventListener("playing", () => { fl.playingAt = performance.now(); });
    return el;
  };
  Wrapped.prototype = NativeAudio.prototype;
  window.Audio = Wrapped;
  document.addEventListener("click", (e) => { fl.clickAt = e.timeStamp; }, true);
  new MutationObserver(() => { if (!fl.sawWait && document.querySelector(".route-wait")) fl.sawWait = true; })
    .observe(document.documentElement, { childList: true, subtree: true });
})()`;

interface Req {
  url: string;
  type: string;
  start: number;
  end: number;
  bytes: number;
  open: boolean;
  failed: boolean;
}

/** Follows every request of a page through the DevTools protocol. */
class NetLog {
  readonly reqs = new Map<string, Req>();
  lastActivity = Date.now();
  t0 = 0;
  constructor(private readonly cdp: CDPSession) {
    cdp.on("Network.requestWillBeSent", (e: { requestId: string; request: { url: string }; type?: string; timestamp: number }) => {
      this.lastActivity = Date.now();
      const prior = this.reqs.get(e.requestId);
      this.reqs.set(e.requestId, { url: e.request.url, type: e.type ?? prior?.type ?? "Other", start: e.timestamp, end: 0, bytes: 0, open: true, failed: false });
    });
    cdp.on("Network.responseReceived", (e: { requestId: string; type: string }) => {
      const r = this.reqs.get(e.requestId);
      if (r !== undefined) r.type = e.type;
    });
    cdp.on("Network.loadingFinished", (e: { requestId: string; encodedDataLength: number; timestamp: number }) => {
      this.lastActivity = Date.now();
      const r = this.reqs.get(e.requestId);
      if (r === undefined) return;
      r.bytes = e.encodedDataLength;
      r.end = e.timestamp;
      r.open = false;
    });
    cdp.on("Network.loadingFailed", (e: { requestId: string; timestamp: number }) => {
      this.lastActivity = Date.now();
      const r = this.reqs.get(e.requestId);
      if (r === undefined) return;
      r.failed = true;
      r.end = e.timestamp;
      r.open = false;
    });
  }
  openCount(): number {
    let n = 0;
    for (const r of this.reqs.values()) if (r.open && !r.url.startsWith("data:")) n++;
    return n;
  }
  /** Waits until no request has been open for IDLE_MS. Returns false on timeout. */
  async idle(): Promise<boolean> {
    const until = Date.now() + IDLE_TIMEOUT_MS;
    while (Date.now() < until) {
      if (this.openCount() === 0 && Date.now() - this.lastActivity >= IDLE_MS) return true;
      await sleep(100);
    }
    return false;
  }
  scripts(origin: string): Req[] {
    return [...this.reqs.values()].filter((r) => r.type === "Script" && r.url.startsWith(origin));
  }
}

async function newContext(browser: Browser, size: Size, origin: string, blocked: string[]): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    blocked.push(url);
    return route.abort("blockedbyclient");
  });
  await context.addInitScript(OBSERVERS);
  return context;
}

async function throttled(page: Page): Promise<{ cdp: CDPSession; net: NetLog }> {
  const cdp = await page.context().newCDPSession(page);
  const net = new NetLog(cdp);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", NETWORK);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
  return { cdp, net };
}

async function unthrottled(page: Page): Promise<NetLog> {
  const cdp = await page.context().newCDPSession(page);
  const net = new NetLog(cdp);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  return net;
}

const ev = async <T>(page: Page, expression: string): Promise<T> => (await page.evaluate(expression)) as T;

const base = (url: string): string => new URL(url).pathname.split("/").pop() ?? url;

/** The font faces (family, weight, style) that the text inside the viewport is drawn with. */
const ABOVE_FOLD_FACES = `(() => {
  const faces = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.textContent || node.textContent.trim() === "") continue;
    const el = node.parentElement;
    if (!el) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue;
    if (el.closest(".visually-hidden, .sr-only, [hidden]")) continue;
    const family = cs.fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "");
    faces.add(family + " " + cs.fontWeight + " " + cs.fontStyle);
  }
  return Array.from(faces).sort();
})()`;

// ---------------------------------------------------------------------------
// The measurements

interface LoadRun {
  fcpMs: number;
  lcpMs: number;
  lcpElement: string;
  cls: number;
  shifts: unknown[];
  jsBytes: number;
  cssBytes: number;
  fontBytes: number;
  totalBytes: number;
  requests: number;
  idleReached: boolean;
  scripts: { file: string; bytes: number }[];
  fonts: { file: string; bytes: number; startMs: number }[];
  preloadedFonts: string[];
  loadedFaces: string[];
  aboveFoldFaces: string[];
}

async function loadOnce(browser: Browser, origin: string, size: Size, blocked: string[], shotName: string | null): Promise<LoadRun> {
  const context = await newContext(browser, size, origin, blocked);
  const page = await context.newPage();
  try {
    const { net } = await throttled(page);
    await page.goto(`${origin}/#/`, { waitUntil: "load", timeout: IDLE_TIMEOUT_MS });
    const idleReached = await net.idle();
    // Requests that finished before the page went idle; nothing is triggered by input here.
    const done = [...net.reqs.values()].filter((r) => r.url.startsWith(origin) && !r.open && !r.failed);
    const sum = (rs: Req[]): number => rs.reduce((n, r) => n + r.bytes, 0);
    const first = Math.min(...done.map((r) => r.start));
    const fl = await ev<{ lcp: number; lcpEl: string; shifts: Shift[] }>(page, `({ lcp: window.__fl.lcp, lcpEl: window.__fl.lcpEl, shifts: window.__fl.shifts })`);
    const fcp = await ev<number>(page, `(performance.getEntriesByName("first-contentful-paint")[0] || { startTime: NaN }).startTime`);
    const faces = await ev<string[]>(page, `Array.from(document.fonts).filter((f) => f.status === "loaded").map((f) => f.family.replace(/^["']|["']$/g, "") + " " + f.weight + " " + f.style).sort()`);
    const preloads = await ev<string[]>(page, `Array.from(document.querySelectorAll('link[rel="preload"][as="font"]')).map((l) => l.getAttribute("href"))`);
    const above = await ev<string[]>(page, ABOVE_FOLD_FACES);
    if (shotName !== null && !DRY) await page.screenshot({ path: join(FIRST_LOAD_DIR, shotName) });
    const scripts = done.filter((r) => r.type === "Script");
    const fonts = done.filter((r) => r.type === "Font");
    return {
      fcpMs: Math.round(fcp),
      lcpMs: Math.round(fl.lcp),
      lcpElement: fl.lcpEl,
      cls: Number(clsOf(fl.shifts).toFixed(4)),
      shifts: fl.shifts,
      jsBytes: sum(scripts),
      cssBytes: sum(done.filter((r) => r.type === "Stylesheet")),
      fontBytes: sum(fonts),
      totalBytes: sum(done),
      requests: done.length,
      idleReached,
      scripts: scripts.map((r) => ({ file: base(r.url), bytes: r.bytes })),
      fonts: fonts.map((r) => ({ file: base(r.url), bytes: r.bytes, startMs: Math.round((r.start - first) * 1000) })),
      preloadedFonts: preloads.map((h) => base(new URL(h, origin).href)),
      loadedFaces: faces,
      aboveFoldFaces: above,
    };
  } finally {
    await context.close();
  }
}

interface Check {
  name: string;
  viewport: string;
  status: "passed" | "failed" | "not-run";
  detail: string;
}

interface RouteRun {
  prefetchOnHover: string[];
  prefetchOnFocus: string[];
  clickToRecordMs: number;
  /** Requests that started after the click on the hovered card, with their durations (-1 while still open). */
  afterClick: { url: string; ms: number }[];
  needleDropsMs: number[];
  needleMedianMs: number;
  fallback: Record<string, { seen: boolean; headerBefore: unknown; headerAfter: unknown; mainTopBefore: number; mainTopAfter: number }>;
}

/** The visible header and the top of the visible main: what must not move when a route chunk arrives. */
const HEADER_BOX = `(() => {
  const el = Array.from(document.querySelectorAll(".floor-head")).filter((e) => e.getBoundingClientRect().height > 0)[0];
  const main = Array.from(document.querySelectorAll("main")).filter((e) => e.getBoundingClientRect().height > 0)[0];
  const r = el ? el.getBoundingClientRect() : null;
  return { header: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null, mainTop: main ? Math.round(main.getBoundingClientRect().top) : -1 };
})()`;

async function routeChecks(browser: Browser, origin: string, blocked: string[], checks: Check[]): Promise<RouteRun> {
  const out: RouteRun = { prefetchOnHover: [], prefetchOnFocus: [], clickToRecordMs: Number.NaN, afterClick: [], needleDropsMs: [], needleMedianMs: Number.NaN, fallback: {} };
  const note = (name: string, viewport: string, ok: boolean | null, detail: string): void => {
    checks.push({ name, viewport, status: ok === null ? "not-run" : ok ? "passed" : "failed", detail });
    console.log(`${ok === null ? "skip" : ok ? "pass" : "FAIL"}  ${name} [${viewport}] ${detail}`);
  };
  const size = SIZES[0];

  // Hover: the record page's chunk is fetched before the click. Unthrottled, so it measures the app, not the network.
  {
    const context = await newContext(browser, size, origin, blocked);
    const page = await context.newPage();
    const net = await unthrottled(page);
    await page.goto(`${origin}/#/`, { waitUntil: "load" });
    await page.waitForSelector(".grid .card-link", { timeout: 60_000 });
    await net.idle();
    const before = new Set(net.scripts(origin).map((r) => r.url));
    await page.hover(".grid .card-item:first-child .card-link");
    await sleep(1500);
    out.prefetchOnHover = net.scripts(origin).filter((r) => !before.has(r.url)).map((r) => base(r.url));
    note("hovering a record card fetches a new script chunk before any click", label(size), out.prefetchOnHover.length > 0, out.prefetchOnHover.join(", ") || "no new script");

    const seenBefore = new Set(net.reqs.keys());
    const t0 = Date.now();
    await page.click(".grid .card-item:first-child .card-link");
    await page.waitForSelector(".tt-title", { timeout: 30_000 });
    out.clickToRecordMs = Date.now() - t0;
    out.afterClick = [...net.reqs.entries()]
      .filter(([id]) => !seenBefore.has(id))
      .map(([, r]) => ({ url: new URL(r.url).pathname, ms: r.open ? -1 : Math.round((r.end - r.start) * 1000) }));
    note("after the hover, the record page shows its title within 400 ms of the click", label(size), out.clickToRecordMs <= CLICK_LIMIT_MS, `${out.clickToRecordMs} ms from the click to the title`);
    const sawWait = await ev<boolean>(page, `window.__fl.sawWait === true`);
    note("after the hover, the click shows no fallback", label(size), !sawWait, sawWait ? "the fallback showed" : "no fallback");

    // The needle drop, once the original has loaded.
    const loaded = await page
      .waitForFunction(`window.__fl.audios.length > 0 && window.__fl.audios[0].readyState >= 4`, undefined, { timeout: 60_000 })
      .then(() => true)
      .catch(() => false);
    if (!loaded) {
      note("the needle drop after the audio is loaded", label(size), null, "the original did not reach HAVE_ENOUGH_DATA within 60 s");
    } else {
      for (let i = 0; i < 5; i++) {
        await ev(page, `window.__fl.playingAt = 0`);
        await page.click(".tt-play");
        await page.waitForFunction(`window.__fl.playingAt > 0`, undefined, { timeout: 10_000 });
        out.needleDropsMs.push(Math.round((await ev<number>(page, `window.__fl.playingAt - window.__fl.clickAt`)) * 10) / 10);
        await sleep(400);
        await page.click(".tt-play");
        await sleep(300);
      }
      out.needleMedianMs = median(out.needleDropsMs);
      note(
        `the needle drop stays about 40 ms (median of 5 at most ${NEEDLE_LIMIT_MS} ms)`,
        label(size),
        out.needleMedianMs <= NEEDLE_LIMIT_MS,
        `${out.needleDropsMs.join(", ")} ms; median ${out.needleMedianMs} ms`,
      );
    }
    await context.close();
  }

  // Focus: Tab-style focus on a card's link fetches the chunk too.
  {
    const context = await newContext(browser, size, origin, blocked);
    const page = await context.newPage();
    const net = await unthrottled(page);
    await page.goto(`${origin}/#/`, { waitUntil: "load" });
    await page.waitForSelector(".grid .card-link", { timeout: 60_000 });
    await net.idle();
    const before = new Set(net.scripts(origin).map((r) => r.url));
    await page.focus(".grid .card-item:nth-child(2) .card-link");
    await sleep(1500);
    out.prefetchOnFocus = net.scripts(origin).filter((r) => !before.has(r.url)).map((r) => base(r.url));
    note("focusing a record card's link fetches a new script chunk", label(size), out.prefetchOnFocus.length > 0, out.prefetchOnFocus.join(", ") || "no new script");
    await context.close();
  }

  // The fallback: a cold navigation on the throttled network shows it, and the header and main do not move when the page arrives.
  for (const s of SIZES) {
    const context = await newContext(browser, s, origin, blocked);
    const page = await context.newPage();
    const { net } = await throttled(page);
    await page.goto(`${origin}/#/`, { waitUntil: "load", timeout: IDLE_TIMEOUT_MS });
    await page.waitForSelector(".grid .card-link", { timeout: IDLE_TIMEOUT_MS });
    await net.idle();
    const href = await ev<string>(page, `document.querySelector(".grid .card-item:first-child .card-link").getAttribute("href")`);
    // A hash change with no pointer over a card, so nothing was prefetched.
    await ev(page, `window.location.hash = ${JSON.stringify(href)}`);
    let seen = false;
    let before: { header: unknown; mainTop: number } = { header: null, mainTop: -1 };
    const until = Date.now() + 10_000;
    while (Date.now() < until) {
      if (await ev<boolean>(page, `document.querySelector(".route-wait") !== null`)) {
        seen = true;
        before = await ev(page, HEADER_BOX);
        if (!DRY) await page.screenshot({ path: join(FIRST_LOAD_DIR, `${LABEL}-fallback-${label(s)}.png`) });
        break;
      }
      if (await ev<boolean>(page, `document.querySelector(".tt-title") !== null`)) break;
      await sleep(10);
    }
    await page.waitForSelector(".tt-title", { timeout: IDLE_TIMEOUT_MS });
    await sleep(300);
    const after = await ev<{ header: unknown; mainTop: number }>(page, HEADER_BOX);
    if (!DRY) await page.screenshot({ path: join(FIRST_LOAD_DIR, `${LABEL}-record-${label(s)}.png`) });
    out.fallback[label(s)] = { seen, headerBefore: before.header, headerAfter: after.header, mainTopBefore: before.mainTop, mainTopAfter: after.mainTop };
    if (!seen) {
      note("a styled fallback shows while the record page's chunk loads", label(s), false, "no .route-wait element was seen before the record page");
    } else {
      note("a styled fallback shows while the record page's chunk loads", label(s), true, "seen");
      const same = JSON.stringify(before.header) === JSON.stringify(after.header) && before.mainTop === after.mainTop;
      note("the header and main do not move when the record page replaces the fallback", label(s), same, `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
    }
    await context.close();
  }
  return out;
}

// ---------------------------------------------------------------------------
// Results

interface LabelResult {
  at: string;
  network: typeof NETWORK;
  cpuSlowdown: number;
  runs: number;
  served: string;
  loads: Record<string, { median: { fcpMs: number; lcpMs: number; cls: number; jsBytes: number; totalBytes: number }; runs: LoadRun[] }>;
  route: RouteRun | null;
  checks: Check[];
  blockedRequests: string[];
}

const kb = (n: number): string => (Number.isFinite(n) ? `${(n / 1024).toFixed(1)} KiB` : "n/a");
const ms = (n: number): string => (Number.isFinite(n) ? `${Math.round(n)} ms` : "n/a");

function summary(all: Record<string, LabelResult>): string {
  const labels = ["baseline", "after", ...Object.keys(all).filter((l) => l !== "baseline" && l !== "after")].filter((l) => all[l] !== undefined);
  const lines: string[] = [
    "# first-load-check: measurements",
    "",
    `Built output served locally with gzip, API and audio from the Dev_Server. Network ${NETWORK.downloadThroughput * 8 / 1_000_000} Mbps down, ${NETWORK.uploadThroughput * 8 / 1000} kbps up, ${NETWORK.latency} ms RTT; CPU ${CPU_SLOWDOWN}x slower. Edge (headless). Medians of the runs.`,
    "",
    "| Viewport | Measure | " + labels.join(" | ") + " |",
    "| --- | --- | " + labels.map(() => "---").join(" | ") + " |",
  ];
  for (const s of SIZES) {
    const v = label(s);
    const row = (name: string, pick: (r: LabelResult) => string): void => {
      lines.push(`| ${v} | ${name} | ${labels.map((l) => (all[l] ? pick(all[l] as LabelResult) : "")).join(" | ")} |`);
    };
    row("First Contentful Paint", (r) => ms(r.loads[v]?.median.fcpMs ?? Number.NaN));
    row("Largest Contentful Paint", (r) => ms(r.loads[v]?.median.lcpMs ?? Number.NaN));
    row("CLS", (r) => String(r.loads[v]?.median.cls ?? "n/a"));
    row("JS transferred before idle", (r) => kb(r.loads[v]?.median.jsBytes ?? Number.NaN));
    row("All bytes before idle", (r) => kb(r.loads[v]?.median.totalBytes ?? Number.NaN));
    row("Fonts fetched", (r) => (r.loads[v]?.runs[0]?.fonts ?? []).map((f) => f.file.replace(/-[\w-]{8}\.woff2?$/, "")).join(", ") || "none");
    row("Fonts preloaded", (r) => (r.loads[v]?.runs[0]?.preloadedFonts ?? []).map((f) => f.replace(/-[\w-]{8}\.woff2?$/, "")).join(", ") || "none");
    row("Faces in the first viewport", (r) => (r.loads[v]?.runs[0]?.aboveFoldFaces ?? []).join(", "));
  }
  lines.push("", "## Record page", "", "| Measure | " + labels.join(" | ") + " |", "| --- | " + labels.map(() => "---").join(" | ") + " |");
  const rrow = (name: string, pick: (r: RouteRun) => string): void => {
    lines.push(`| ${name} | ${labels.map((l) => { const rr = all[l]?.route; return rr ? pick(rr) : "n/a"; }).join(" | ")} |`);
  };
  rrow("Scripts fetched on hover", (r) => r.prefetchOnHover.join(", ") || "none");
  rrow("Scripts fetched on focus", (r) => r.prefetchOnFocus.join(", ") || "none");
  rrow("Click to record title (after hover, unthrottled)", (r) => ms(r.clickToRecordMs));
  rrow("Needle drop, median of 5", (r) => ms(r.needleMedianMs));
  rrow("Needle drop, first of 5 (starts the audio context)", (r) => ms(r.needleDropsMs[0] ?? Number.NaN));
  lines.push("", "## Layout shifts", "", "Every shift above 0.001 in the first run of each viewport: time after navigation, value, and each moved element with its box before and after (x, y, width, height).");
  const boxText = (b: unknown): string => {
    const r = b as { x: number; y: number; w: number; h: number } | null;
    return r === null || r === undefined ? "none" : `${r.x},${r.y} ${r.w}x${r.h}`;
  };
  for (const l of labels) {
    for (const s of SIZES) {
      const run = all[l]?.loads[label(s)]?.runs[0];
      if (run === undefined) continue;
      const shifts = (run.shifts as { t: number; v: number; nodes?: string[]; sources?: { node: string; from: unknown; to: unknown }[] }[]).filter((x) => x.v > SHIFT_FLOOR);
      lines.push("", `### ${l}, ${label(s)} (CLS ${run.cls})`, "");
      if (shifts.length === 0) lines.push("- none above 0.001");
      for (const x of shifts) {
        const where = x.sources !== undefined ? x.sources.map((src) => `${src.node || "(text)"} ${boxText(src.from)} -> ${boxText(src.to)}`).join("; ") : (x.nodes ?? []).join(", ");
        lines.push(`- ${Math.round(x.t)} ms, ${x.v.toFixed(4)}: ${where}`);
      }
    }
  }
  for (const l of labels) {
    const r = all[l] as LabelResult;
    const failed = r.checks.filter((c) => c.status !== "passed");
    lines.push("", `## Checks: ${l} (${r.at})`, "", `${r.checks.length - failed.length} of ${r.checks.length} passed.`, "");
    for (const c of r.checks) lines.push(`- ${c.status === "passed" ? "pass" : c.status === "failed" ? "FAIL" : "not run"}: ${c.name} [${c.viewport}]. ${c.detail}`);
  }
  return `${lines.join("\n")}\n`;
}

async function reachable(): Promise<string | null> {
  try {
    const r = await fetch(`${DEV_ORIGIN}/api/crates`, { signal: AbortSignal.timeout(10_000) });
    return r.ok ? null : `GET /api/crates answered ${r.status}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function main(): Promise<number> {
  mkdirSync(FIRST_LOAD_DIR, { recursive: true });
  if (!existsSync(join(ASSETS, "index.html"))) {
    console.error(`first-load-check: ${join(ASSETS, "index.html")} not found. Run "npm run build" first.`);
    return 1;
  }
  const down = await reachable();
  if (down !== null) {
    console.error(`first-load-check did not run: the Dev_Server at ${DEV_ORIGIN} is not reachable (${down}). This script starts no Dev_Server.`);
    return 2;
  }
  const { server, origin } = await startServer();
  const blocked: string[] = [];
  const checks: Check[] = [];
  const result: LabelResult = {
    at: new Date().toISOString(),
    network: NETWORK,
    cpuSlowdown: CPU_SLOWDOWN,
    runs: RUNS,
    served: `${origin} (built output; /api, /audio and /mcp from ${DEV_ORIGIN})`,
    loads: {},
    route: null,
    checks,
    blockedRequests: blocked,
  };
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    for (const s of SIZES) {
      const runs: LoadRun[] = [];
      for (let i = 0; i < RUNS; i++) {
        const run = await loadOnce(browser, origin, s, blocked, i === 0 ? `${LABEL}-shop-floor-${label(s)}.png` : null);
        console.log(`${LABEL} ${label(s)} run ${i + 1}: FCP ${run.fcpMs} ms, LCP ${run.lcpMs} ms (${run.lcpElement}), CLS ${run.cls}, JS ${run.jsBytes} B, all ${run.totalBytes} B${run.idleReached ? "" : " (idle not reached)"}; fonts ${run.fonts.map((f) => `${f.file.replace(/-[\w-]{8}\.woff2?$/, "")}@${f.startMs}`).join(" ")}`);
        if (DRY) {
          for (const x of run.shifts as { t: number; v: number; sources?: { node: string; from: unknown; to: unknown }[] }[]) {
            if (x.v > SHIFT_FLOOR) console.log(`  shift ${Math.round(x.t)} ms ${x.v.toFixed(4)} ${JSON.stringify(x.sources)}`);
          }
        }
        runs.push(run);
      }
      const m = {
        fcpMs: median(runs.map((r) => r.fcpMs)),
        lcpMs: median(runs.map((r) => r.lcpMs)),
        cls: Number(median(runs.map((r) => r.cls)).toFixed(4)),
        jsBytes: median(runs.map((r) => r.jsBytes)),
        totalBytes: median(runs.map((r) => r.totalBytes)),
      };
      result.loads[label(s)] = { median: m, runs };
      const idle = runs.every((r) => r.idleReached);
      checks.push({ name: "the page went idle in every run", viewport: label(s), status: idle ? "passed" : "failed", detail: idle ? "yes" : "a run timed out" });
      if (LABEL === "after") {
        // steady-floor R3: every run, not only the median, stays under the limit.
        const worst = Math.max(...runs.map((r) => r.cls));
        checks.push({
          name: `the shop floor's CLS is under ${CLS_LIMIT} in every run`,
          viewport: label(s),
          status: worst < CLS_LIMIT ? "passed" : "failed",
          detail: `runs ${runs.map((r) => r.cls).join(", ")}; worst ${worst}`,
        });
      }
    }
    result.route = await routeChecks(browser, origin, blocked, checks);
  } catch (e) {
    checks.push({ name: "script", viewport: "-", status: "failed", detail: e instanceof Error ? e.message : String(e) });
    console.error(e);
  } finally {
    await browser.close().catch(() => undefined);
    server.close();
  }
  if (blocked.length > 0) checks.push({ name: "no request to another origin", viewport: "-", status: "failed", detail: blocked.join(", ") });

  const bad = checks.filter((c) => c.status !== "passed");
  if (DRY) {
    console.log(JSON.stringify({ route: result.route }, null, 2));
    console.log(`first-load-check (dry, nothing written): ${bad.length} check(s) failed or did not run.`);
    return bad.length === 0 ? 0 : 1;
  }
  const file = join(FIRST_LOAD_DIR, "results.json");
  const all: Record<string, LabelResult> = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, LabelResult>) : {};
  all[LABEL] = result;
  writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`, "utf8");
  writeFileSync(join(FIRST_LOAD_DIR, "summary.md"), summary(all), "utf8");
  console.log(bad.length === 0 ? "first-load-check: all checks passed." : `first-load-check: ${bad.length} check(s) failed or did not run.`);
  return bad.length === 0 ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (e: unknown) => {
      console.error(e);
      process.exitCode = 1;
    },
  );
}
