// Browser check (shop-redesign task 13.1, requirements R11). Drives the installed Edge through
// playwright-core (channel "msedge": no browser download) against the running Dev_Server.
//
//   npx tsx scripts/check-browser.ts        (or: npm run check:browser)
//
// Rules this script keeps:
//   - The only origin it opens is http://localhost:5173. It starts no server. Every request to
//     another origin is aborted by a route handler and listed under "blockedRequests".
//   - It writes screenshots and results.json under .kiro/specs/shop-redesign/checks/ and nothing else.
//   - Each check catches its own errors, records them and lets the next check run. results.json is
//     always written. Exit code: 0 all checks passed; 1 a check failed or could not run; 2 the
//     Dev_Server is not reachable.
//   - It uses the Dev_Server's existing catalog only.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { runFirstVisitChecks } from "./first-visit-checks.ts";
import { runProgramChecks } from "./the-program-checks.ts";
import { starterFormOf, starterSections } from "../src/app/audio/starterChords.ts";
import { emptyBank } from "../src/app/audio/padBank.ts";
import { emptyScene } from "../src/app/audio/sceneModel.ts";
import type { Browser, BrowserContext, Download, Page } from "playwright-core";

const ORIGIN = "http://localhost:5173";
const PAD_RECORD = "columbia-14093-d-down-home-blues";
const PAD_KEYS = ["A", "S", "D", "F", "J", "K", "L", ";"] as const;
const SILENT = 0.001;
const FLASH_LIMIT_MS = 50;
const DRAG_TOLERANCE_S = 0.01;
const GREYED_NOTE = "didn't come through cleanly";

const SIZES = [
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 360, height: 780 },
] as const;

const SCREENS = ["shop-floor", "turntable", "seance-table", "export-sheet"] as const;
type Screen = (typeof SCREENS)[number];

// GRAMOPHANTOM_CHECKS_DIR redirects every output, so a regression run does not overwrite earlier specs' results.
const REDIRECT = process.env.GRAMOPHANTOM_CHECKS_DIR;
const OUT_DIR = REDIRECT ?? join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "shop-redesign", "checks");

// ---------------------------------------------------------------------------
// Results

type Status = "passed" | "failed" | "not-run";

interface CheckResult {
  id: string;
  requirement: string;
  status: Status;
  reason?: string;
}

const SONG_OUT_DIR = REDIRECT === undefined ? join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "song-builder", "checks") : join(REDIRECT, "song-builder");

const checks: CheckResult[] = [];
const blocked: string[] = [];
const songBlocked: string[] = [];
const data: Record<string, unknown> = {};
const songData: Record<string, unknown> = {};

function record(id: string, requirement: string, status: Status, reason?: string): void {
  checks.push(reason === undefined ? { id, requirement, status } : { id, requirement, status, reason });
  console.log(`${status.toUpperCase().padEnd(7)} ${id}${reason === undefined ? "" : `: ${reason}`}`);
}

/** Runs one check. A thrown error is recorded as a failure and the script goes on. */
async function guarded(id: string, requirement: string, run: () => Promise<{ ok: boolean; reason?: string }>): Promise<void> {
  try {
    const r = await run();
    record(id, requirement, r.ok ? "passed" : "failed", r.reason);
  } catch (e) {
    record(id, requirement, "failed", `error: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function summarize(list: CheckResult[]): { total: number; passed: number; failed: number; notRun: number } {
  const failed = list.filter((c) => c.status === "failed").length;
  const notRun = list.filter((c) => c.status === "not-run").length;
  return { total: list.length, passed: list.length - failed - notRun, failed, notRun };
}

/** Checks whose id starts with this prefix belong to the song-builder spec and go to its own results file. */
const SONG_PREFIX = "song-builder:";

function writeResults(extra: Record<string, unknown>): void {
  mkdirSync(OUT_DIR, { recursive: true });
  const shopChecks = checks.filter((c) => !c.id.startsWith(SONG_PREFIX) && !c.id.startsWith("better-songs:"));
  const body = {
    origin: ORIGIN,
    at: new Date().toISOString(),
    summary: summarize(shopChecks),
    checks: shopChecks,
    blockedRequests: blocked,
    ...extra,
    data,
  };
  // A `--only better-songs` run has no shop checks and must not overwrite the shop-redesign results.
  if (shopChecks.length > 0 || checks.length === 0) writeFileSync(join(OUT_DIR, "results.json"), `${JSON.stringify(body, null, 2)}\n`, "utf8");

  const songChecks = checks.filter((c) => c.id.startsWith(SONG_PREFIX));
  if (songChecks.length > 0) {
    mkdirSync(SONG_OUT_DIR, { recursive: true });
    const songBody = {
      origin: ORIGIN,
      record: PAD_RECORD,
      at: new Date().toISOString(),
      summary: summarize(songChecks),
      checks: songChecks,
      blockedRequests: songBlocked,
      data: songData,
    };
    writeFileSync(join(SONG_OUT_DIR, "results.json"), `${JSON.stringify(songBody, null, 2)}\n`, "utf8");
  }

  // better-songs 17.3: its own results file.
  const bsChecks = checks.filter((c) => c.id.startsWith("better-songs:"));
  if (bsChecks.length > 0) {
    mkdirSync(BS_OUT_DIR, { recursive: true });
    const bsBody = {
      origin: ORIGIN,
      record: PAD_RECORD,
      at: new Date().toISOString(),
      summary: summarize(bsChecks),
      checks: bsChecks,
      blockedRequests: bsBlocked,
      data: bsData,
    };
    writeFileSync(join(BS_OUT_DIR, "results.json"), `${JSON.stringify(bsBody, null, 2)}\n`, "utf8");
  }
}

// ---------------------------------------------------------------------------
// Helpers

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Evaluates a source string in the page (the CLI tsconfig has no DOM types). */
async function ev<T>(page: Page, expression: string): Promise<T> {
  return (await page.evaluate(expression)) as T;
}

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(`${ORIGIN}${path}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`GET ${path} answered ${res.status}`);
  return (await res.json()) as unknown;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

async function reachable(): Promise<string | null> {
  try {
    const res = await fetch(`${ORIGIN}/`, { signal: AbortSignal.timeout(10_000) });
    return res.status === 200 ? null : `GET / answered ${res.status}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

function hashFor(screen: Screen, id: string): string {
  const rec = `#/record/${encodeURIComponent(id)}`;
  if (screen === "shop-floor") return "#/";
  if (screen === "turntable") return rec;
  if (screen === "seance-table") return `${rec}/seance`;
  return `${rec}/export`;
}

/** The selector that shows a screen has drawn. A miss is recorded and the screenshot is still taken. */
const READY: Record<Screen, string> = {
  "shop-floor": "figure[role='img']",
  turntable: ".summon",
  "seance-table": ".pb-pad",
  "export-sheet": ".ex-title",
};

async function openScreen(page: Page, screen: Screen, id: string): Promise<string | null> {
  // A fresh load each time: a hash-only change would keep the previous screen mounted.
  await page.goto("about:blank");
  await page.goto(`${ORIGIN}/${hashFor(screen, id)}`, { waitUntil: "load", timeout: 30_000 });
  try {
    await page.waitForSelector(READY[screen], { timeout: 20_000 });
  } catch {
    await sleep(500);
    return `${READY[screen]} did not appear within 20 s`;
  }
  await sleep(800);
  return null;
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** Finds a visible link or button by exact text, outside any open dialog, and returns its rectangle. */
function rectOfText(text: string): string {
  return `(() => {
    const els = Array.from(document.querySelectorAll("a, button")).filter((el) => {
      if ((el.textContent || "").trim() !== ${JSON.stringify(text)}) return false;
      return !el.closest("[role='dialog'], .ex-sheet");
    });
    const el = els[0];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  })()`;
}

const RECT_OF_SELECTOR = (selector: string): string => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
})()`;

const inside = (r: Rect, w: number, h: number): boolean => r.left >= 0 && r.top >= 0 && r.right <= w && r.bottom <= h;

// ---------------------------------------------------------------------------
// Check 1: screens, sizes, horizontal scroll, positions

interface GridMeasure {
  found: boolean;
  cells: number;
  minCellWidth: number;
  minCellHeight: number;
  gridScrollWidth: number;
  gridClientWidth: number;
  cardLeft: number;
  cardRight: number;
  cardTop: number;
  cardBottom: number;
  cardWidth: number;
  cellsRight: number;
  padsBottom: number;
  innerHeight: number;
  pageScrollHeight: number;
  rowsOfCells: number;
}

const MEASURE_GRID = `(() => {
  const card = document.querySelector(".st-grid-card");
  const scroll = document.querySelector(".sg-scroll");
  const cells = Array.from(document.querySelectorAll(".sg-cell"));
  if (!card || !scroll || cells.length === 0) return null;
  const c = card.getBoundingClientRect();
  const rects = cells.map((el) => el.getBoundingClientRect());
  const pads = document.querySelector(".st-pads-card");
  return {
    found: true,
    cells: cells.length,
    minCellWidth: Math.round(Math.min(...rects.map((r) => r.width)) * 10) / 10,
    minCellHeight: Math.round(Math.min(...rects.map((r) => r.height)) * 10) / 10,
    gridScrollWidth: scroll.scrollWidth,
    gridClientWidth: scroll.clientWidth,
    cardLeft: c.left, cardRight: c.right, cardTop: c.top, cardBottom: c.bottom, cardWidth: c.width,
    cellsRight: Math.max(...rects.map((r) => r.right)),
    padsBottom: pads ? pads.getBoundingClientRect().bottom : 0,
    innerHeight: window.innerHeight,
    pageScrollHeight: document.documentElement.scrollHeight,
    rowsOfCells: new Set(rects.filter((r) => r.width > 0).map((r) => Math.round(r.top))).size,
  };
})()`;

interface ScrollRow {
  screen: Screen;
  size: string;
  scrollWidth: number | null;
  clientWidth: number | null;
  pass: boolean;
  note?: string;
}

async function screensCheck(context: BrowserContext, id: string): Promise<void> {
  const rows: ScrollRow[] = [];
  const positions: Array<{ size: string; summon: Rect | null; offering: Rect | null }> = [];
  const gridRows: Array<Record<string, unknown>> = [];
  const fits: Record<string, { found: boolean; insideViewport: boolean; rect: Rect | null }> = {};
  const page = await context.newPage();
  try {
    for (const size of SIZES) {
      await page.setViewportSize({ width: size.width, height: size.height });
      const sizeName = `${size.width}x${size.height}`;
      for (const screen of SCREENS) {
        const checkId = `screen:${screen}@${sizeName}`;
        try {
          const miss = await openScreen(page, screen, id);
          await page.evaluate("window.scrollTo(0, 0)");
          await sleep(150);
          const m = await ev<{ sw: number; cw: number }>(
            page,
            "({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })",
          );
          await page.screenshot({ path: join(OUT_DIR, `${screen}-${sizeName}.png`), fullPage: false });
          const pass = m.sw === m.cw && miss === null;
          rows.push({
            screen,
            size: sizeName,
            scrollWidth: m.sw,
            clientWidth: m.cw,
            pass,
            ...(miss !== null ? { note: miss } : {}),
          });
          record(
            checkId,
            "11.2, 11.3",
            pass ? "passed" : "failed",
            pass ? undefined : miss ?? `scrollWidth ${m.sw} differs from clientWidth ${m.cw}`,
          );

          if (screen === "seance-table") {
            // On phones the drum roll sits behind the Pads / Drum roll switch; open it before measuring.
            if (size.width <= 720) {
              await page.click("#st-tab-roll");
              await sleep(200);
            }
            const g = await ev<GridMeasure | null>(page, MEASURE_GRID);
            gridRows.push({ size: sizeName, ...(g ?? { found: false }) });
            const problems: string[] = [];
            if (g === null) problems.push("step grid not found");
            else {
              if (g.cells !== 80) problems.push(`${g.cells} cells, expected 80`);
              // Look v2: roll cells are 44 px tall everywhere. They are 44 px wide below 1024 px; with a mouse at 1024 px and
              // wider the 16 steps share the card, so they are at least 28 px wide (WCAG 2.2 AA floor is 24 px).
              const wantW = size.width >= 1024 ? 28 : 44;
              if (g.minCellWidth < wantW || g.minCellHeight < 44) problems.push(`smallest cell ${g.minCellWidth} x ${g.minCellHeight}, under ${wantW} x 44`);
              if (g.gridScrollWidth > g.gridClientWidth) problems.push(`grid overflows its box (${g.gridScrollWidth} > ${g.gridClientWidth})`);
              if (g.cardRight > size.width || g.cardLeft < 0) problems.push(`grid card outside the width (${g.cardLeft}..${g.cardRight})`);
              if (g.cellsRight > size.width) problems.push(`a cell reaches ${g.cellsRight}, past the ${size.width} px width`);
              // The page may scroll; the roll sits beside the pads when there is room (at least 560 px wide), else under them.
              if (size.width >= 1024 && g.cardWidth < 560) problems.push(`roll card is ${g.cardWidth} px wide, under 560`);
            }
            record(`step-grid-fit@${sizeName}`, "11.2, 11.3", problems.length === 0 ? "passed" : "failed", problems.join("; ") || undefined);

            const tb = await ev<{ pos: string; h: number } | null>(page, `(() => { const t = document.querySelector(".st-transport"); return t ? { pos: getComputedStyle(t).position, h: t.getBoundingClientRect().height } : null; })()`);
            const tbProblems: string[] = [];
            if (tb === null) tbProblems.push("transport bar not found");
            else {
              if (tb.pos !== "sticky") tbProblems.push(`transport position is ${tb.pos}, not sticky`);
              if (size.width <= 720 && tb.h > 64) tbProblems.push(`phone transport is ${tb.h} px tall, over 64`);
            }
            record(`transport-sticky@${sizeName}`, "11.2", tbProblems.length === 0 ? "passed" : "failed", tbProblems.join("; ") || undefined);
          }

          if (screen === "turntable") {
            const summon = await ev<Rect | null>(page, RECT_OF_SELECTOR(".summon"));
            const offering = await ev<Rect | null>(page, rectOfText("Leave an offering"));
            positions.push({ size: sizeName, summon, offering });
            if (size.width === 1280) {
              const sw = await ev<Rect | null>(page, RECT_OF_SELECTOR(".version-switch"));
              const scrollY = await ev<number>(page, "window.scrollY");
              const entries: Array<[string, Rect | null]> = [
                ["summon", summon],
                ["offering", offering],
                ["cleanDustSwitch", sw],
              ];
              for (const [name, rect] of entries) {
                const ok = rect !== null && scrollY === 0 && inside(rect, size.width, size.height);
                fits[name] = { found: rect !== null, insideViewport: ok, rect };
                record(
                  `turntable-fit:${name}@1280x800`,
                  "11.4",
                  ok ? "passed" : "failed",
                  ok
                    ? undefined
                    : rect === null
                      ? "control not found on the page"
                      : `outside the viewport (scrollY ${scrollY}, top ${rect.top}, bottom ${rect.bottom}, right ${rect.right})`,
                );
              }
            }
          }
        } catch (e) {
          rows.push({ screen, size: sizeName, scrollWidth: null, clientWidth: null, pass: false, note: String(e) });
          record(checkId, "11.2, 11.3", "failed", `error: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
  } finally {
    await page.close();
  }
  data["screens"] = rows;
  data["turntableFit1280x800"] = fits;
  data["summonAndOfferingPositions"] = positions;
  data["stepGrid"] = gridRows;
}

// ---------------------------------------------------------------------------
// Check 2: pads and phrase selection on the Seance_Table

const INSTALL_PROBES = `(() => {
  const s = { down: 0, flashAt: null };
  window.__chk = s;
  const mark = () => { s.down = performance.now(); s.flashAt = null; };
  document.addEventListener("pointerdown", mark, true);
  window.addEventListener("keydown", mark, true);
  new MutationObserver((list) => {
    for (const m of list) {
      const el = m.target;
      if (s.flashAt === null && el.getAttribute && el.getAttribute("data-flash") === "true") s.flashAt = performance.now();
    }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["data-flash"] });
  return true;
})()`;

const READ_SELECTION = `(() => {
  const els = Array.from(document.querySelectorAll(".lane-surface[data-phrase-start]"));
  return els.map((el) => ({ lane: el.getAttribute("data-lane"), start: Number(el.getAttribute("data-phrase-start")),
    end: Number(el.getAttribute("data-phrase-end")) }));
})()`;

/** The 16 pad buttons of the current pad bank: how many there are, how many hold a slice, and whether the table is ready. */
const READ_PADS = `({
  pads: document.querySelectorAll(".pb-pad").length,
  filled: document.querySelectorAll(".pb-pad:not([data-empty])").length,
  filledFrom9: Array.from(document.querySelectorAll(".pb-pad")).map((b, i) => (i >= 8 && !b.hasAttribute("data-empty") ? 1 : 0)).reduce((a, b) => a + b, 0),
  ready: !!document.querySelector(".st-play") && !document.querySelector(".st-play").disabled,
})`;

/** The Pad_Key letters A S D F J K L ; play pads 9 to 16 of a bank, so the old eight chop pads live there. */
const FIRST_KEY_PAD = 8;

/**
 * Fills pads 9 to 16 of the current bank with the 8 equal slices of the Phrase_Selection, using the Chop panel
 * (Equal 8, first pad 9). This is how the eight pads the old Pads panel always showed are made on the pad bank.
 */
async function fillPadsFromPhrase(page: Page): Promise<{ ok: boolean; reason?: string }> {
  await page.getByRole("button", { name: "Equal 8", exact: true }).click({ timeout: 10_000 });
  await page.locator(".pb-chop-col").getByLabel("First pad").selectOption({ value: String(FIRST_KEY_PAD) }, { timeout: 10_000 });
  await page.getByRole("button", { name: `Fill bank A from ${FIRST_KEY_PAD + 1}`, exact: true }).click({ timeout: 10_000 });
  await sleep(400);
  const s = await ev<{ filledFrom9: number; filled: number }>(page, READ_PADS);
  return s.filledFrom9 === 8 && s.filled === 8
    ? { ok: true }
    : { ok: false, reason: `after Fill, ${s.filledFrom9} of pads 9 to 16 hold a slice and ${s.filled} pads are filled; expected 8 and 8` };
}

interface Sel {
  lane: string | null;
  start: number;
  end: number;
}

interface Meter {
  plays: number;
  lastIndex: number;
  lastBufferPeak: number;
  lastOutputPeak: number;
}

const READ_METER = `(window.__gpTable ? window.__gpTable.padMeter() : null)`;

interface HitRow {
  pad: number;
  key: string;
  via: "click" | "key";
  flashMs: number | null;
  flashWithin50ms: boolean;
  playsDelta: number;
  lastIndex: number | null;
  lastBufferPeak: number | null;
  lastOutputPeak: number | null;
  audio: boolean;
}

async function padsCheck(context: BrowserContext, id: string): Promise<void> {
  const page = await context.newPage();
  try {
    await page.setViewportSize({ width: SIZES[0].width, height: SIZES[0].height });
    await page.goto(`${ORIGIN}/${hashFor("seance-table", id)}`, { waitUntil: "load", timeout: 30_000 });

    // Fresh table: wait for it to settle, then read before any user action.
    let ready = false;
    try {
      await page.waitForFunction(
        `window.__gpTable && document.querySelectorAll(".pb-pad").length === 16 &&
          !!document.querySelector(".st-play") && !document.querySelector(".st-play").disabled &&
          document.querySelector(".lane-surface[data-phrase-start]") !== null`,
        undefined,
        { timeout: 40_000 },
      );
      ready = true;
    } catch {
      /* the next checks report what is missing */
    }

    let pre: Sel[] = [];
    await guarded("phrase-preselected", "11.6", async () => {
      pre = await ev<Sel[]>(page, READ_SELECTION);
      data["preselection"] = pre;
      if (pre.length !== 1) return { ok: false, reason: `expected one lane holding a Phrase_Selection, found ${pre.length}` };
      const s = pre[0] as Sel;
      if (!(Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)) {
        return { ok: false, reason: `selection is not a valid range (${s.start}, ${s.end})` };
      }
      return { ok: true };
    });

    await guarded("preselected-slices-audible", "11.5, 5.5", async () => {
      const s = pre[0];
      if (s === undefined || s.lane === null) return { ok: false, reason: "no preselection to measure" };
      const peaks = await ev<number[] | null>(
        page,
        `(() => {
          const b = window.__gpTable.engine.getBuffers().get(${JSON.stringify(s.lane)});
          if (!b) return null;
          const out = [];
          for (let i = 0; i < 8; i++) {
            const a = ${s.start} + ((${s.end} - ${s.start}) * i) / 8, z = ${s.start} + ((${s.end} - ${s.start}) * (i + 1)) / 8;
            let p = 0;
            for (let c = 0; c < b.numberOfChannels; c++) {
              const d = b.getChannelData(c);
              const from = Math.max(0, Math.floor(a * b.sampleRate)), to = Math.min(d.length, Math.ceil(z * b.sampleRate));
              for (let k = from; k < to; k++) { const v = Math.abs(d[k]); if (v > p) p = v; }
            }
            out.push(p);
          }
          return out;
        })()`,
      );
      data["preselectedSlicePeaks"] = { lane: s.lane, start: s.start, end: s.end, peaks };
      if (peaks === null) return { ok: false, reason: "lane buffer not available" };
      const quiet = peaks.filter((p) => !(p > SILENT)).length;
      return quiet === 0 ? { ok: true } : { ok: false, reason: `${quiet} of 8 slices peak at or below ${SILENT}: ${JSON.stringify(peaks)}` };
    });

    // The pad bank starts empty: make the eight slices the old pads showed, on the keys A S D F J K L ;.
    await guarded("chop-fills-pads-9-to-16", "11.6", async () => fillPadsFromPhrase(page));

    await guarded("pads-ready-before-input", "11.6", async () => {
      const states = await ev<{ pads: number; filled: number; filledFrom9: number; ready: boolean }>(page, READ_PADS);
      data["padStatesBeforeInput"] = states;
      const ok = ready && states.pads === 16 && states.filledFrom9 === 8 && states.ready;
      return ok ? { ok: true } : { ok: false, reason: `pads: ${JSON.stringify(states)}${ready ? "" : " (table not ready in 40 s)"}` };
    });

    // Hits: each pad by click, then each by key.
    const meterAvailable = (await ev<Meter | null>(page, READ_METER)) !== null;
    await ev<boolean>(page, INSTALL_PROBES);
    const hits: HitRow[] = [];
    const via: Array<"click" | "key"> = ["click", "key"];
    for (const mode of via) {
      for (let i = 0; i < PAD_KEYS.length; i++) {
        const key = PAD_KEYS[i] as string;
        const hitId = `pad-hit:${mode}:${key}`;
        await guarded(hitId, "11.5", async () => {
          const before = await ev<Meter | null>(page, READ_METER);
          await ev<boolean>(page, "(window.__chk.flashAt = null, window.__chk.down = 0, true)");
          if (mode === "click") await page.locator(".pb-pad").nth(FIRST_KEY_PAD + i).click({ timeout: 10_000 });
          else {
            // Keys go to the window; keep focus off any text field.
            await page.evaluate("document.activeElement && document.activeElement.blur && document.activeElement.blur()");
            await page.keyboard.press(key);
          }
          await sleep(350);
          const t = await ev<{ down: number; flashAt: number | null }>(page, "({ down: window.__chk.down, flashAt: window.__chk.flashAt })");
          const after = await ev<Meter | null>(page, READ_METER);
          const flashMs = t.flashAt === null ? null : Math.round((t.flashAt - t.down) * 10) / 10;
          const flashOk = flashMs !== null && flashMs <= FLASH_LIMIT_MS;
          const playsDelta = after !== null && before !== null ? after.plays - before.plays : 0;
          const audio =
            after !== null &&
            playsDelta > 0 &&
            after.lastIndex === FIRST_KEY_PAD + i &&
            (after.lastOutputPeak > SILENT || after.lastBufferPeak > SILENT);
          hits.push({
            pad: FIRST_KEY_PAD + i,
            key,
            via: mode,
            flashMs,
            flashWithin50ms: flashOk,
            playsDelta,
            lastIndex: after?.lastIndex ?? null,
            lastBufferPeak: after?.lastBufferPeak ?? null,
            lastOutputPeak: after?.lastOutputPeak ?? null,
            audio,
          });
          if (!meterAvailable) return { ok: false, reason: "window.__gpTable.padMeter is not available (dev build only)" };
          const problems: string[] = [];
          if (!flashOk) problems.push(flashMs === null ? "no data-flash appeared" : `data-flash after ${flashMs} ms`);
          if (!audio) problems.push(`no peak above ${SILENT} (plays +${playsDelta}, output ${after?.lastOutputPeak}, buffer ${after?.lastBufferPeak})`);
          return problems.length === 0 ? { ok: true } : { ok: false, reason: problems.join("; ") };
        });
        await sleep(150);
      }
    }
    data["padHits"] = hits;

    // Drag across a lane's waveform.
    await guarded("drag-replaces-selection", "11.7", async () => {
      const preSel = (await ev<Sel[]>(page, READ_SELECTION))[0];
      if (preSel === undefined) return { ok: false, reason: "no preselection to compare with" };
      const lanes = await ev<Array<{ lane: string; duration: number }>>(
        page,
        `(() => {
          const bufs = window.__gpTable.engine.getBuffers();
          return Array.from(document.querySelectorAll(".lane-surface")).map((el) => {
            const lane = el.getAttribute("data-lane");
            const b = bufs.get(lane);
            return { lane, duration: b ? b.duration : 0 };
          }).filter((l) => l.duration > 0.5);
        })()`,
      );
      const target = lanes[0];
      if (target === undefined) return { ok: false, reason: "no lane with a decoded buffer to drag across" };
      const surface = page.locator(`.lane-surface[data-lane="${target.lane}"]`).first();
      // The transport is sticky, so scroll the lane to the middle of the view, clear of the bar.
      await page.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })");
      await sleep(300);
      const box = await surface.boundingBox();
      if (box === null) return { ok: false, reason: "the lane surface has no box" };

      const tries: Array<[number, number]> = [
        [0.25, 0.55],
        [0.15, 0.7],
      ];
      let chosen = tries[0] as [number, number];
      for (const t of tries) {
        const s = t[0] * target.duration;
        const e = t[1] * target.duration;
        if (Math.abs(s - preSel.start) > DRAG_TOLERANCE_S || Math.abs(e - preSel.end) > DRAG_TOLERANCE_S) {
          chosen = t;
          break;
        }
      }
      const x1 = box.x + box.width * chosen[0];
      const x2 = box.x + box.width * chosen[1];
      const y = box.y + box.height / 2;
      // Record what the pointer actually lands on, so a covered surface is named in the results.
      const hit = await ev<{ tag: string; cls: string; isSurface: boolean } | null>(
        page,
        `(() => {
          const el = document.elementFromPoint(${x1}, ${y});
          if (el === null) return null;
          const surface = document.querySelector('.lane-surface[data-lane="${target.lane}"]');
          return { tag: el.tagName, cls: String(el.className), isSurface: surface !== null && (el === surface || surface.contains(el)) };
        })()`,
      );
      data["dragHitTest"] = { hit, box, x1, y, scrollY: await ev<number>(page, "window.scrollY") };
      const t0 = Date.now();
      await page.mouse.move(x1, y);
      await page.mouse.down();
      for (let k = 1; k <= 12; k++) {
        await page.mouse.move(x1 + ((x2 - x1) * k) / 12, y);
        await sleep(15);
      }
      await page.mouse.up();
      const dragMs = Date.now() - t0;
      await sleep(400);

      const expectedStart = Math.max(0, ((x1 - box.x) / box.width) * target.duration);
      const expectedEnd = Math.min(target.duration, ((x2 - box.x) / box.width) * target.duration);
      const after = await ev<Sel[]>(page, READ_SELECTION);
      const sel = after[0];
      const audioSpan = expectedEnd - expectedStart;
      data["drag"] = { lane: target.lane, laneDuration: target.duration, dragWallMs: dragMs, audioSpanSeconds: audioSpan,
        preselection: preSel, dragged: { start: expectedStart, end: expectedEnd }, selectionAfter: sel ?? null };
      if (audioSpan < 0.08) return { ok: false, reason: `dragged span is only ${audioSpan} s of audio` };
      if (sel === undefined || after.length !== 1) return { ok: false, reason: `expected one selection after the drag, found ${after.length}` };
      const matches = Math.abs(sel.start - expectedStart) <= DRAG_TOLERANCE_S && Math.abs(sel.end - expectedEnd) <= DRAG_TOLERANCE_S;
      const differs = Math.abs(sel.start - preSel.start) > DRAG_TOLERANCE_S || Math.abs(sel.end - preSel.end) > DRAG_TOLERANCE_S;
      if (!matches) return { ok: false, reason: `selection ${sel.start}..${sel.end} is not the dragged range ${expectedStart}..${expectedEnd} within 10 ms` };
      if (!differs) return { ok: false, reason: "selection still equals the preselection" };
      return { ok: true };
    });
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Check 3: greyed lanes for the withheld kinds

async function findWithheldRecord(): Promise<{ id: string; kinds: string[] } | null> {
  const kindsOf = (detail: unknown): string[] => {
    if (!isObj(detail) || detail["status"] !== "cleared" || !Array.isArray(detail["withheld"])) return [];
    const out: string[] = [];
    for (const w of detail["withheld"]) if (isObj(w) && typeof w["kind"] === "string") out.push(w["kind"]);
    return out;
  };
  const first = kindsOf(await getJson(`/api/records/${encodeURIComponent(PAD_RECORD)}`));
  if (first.length > 0) return { id: PAD_RECORD, kinds: first };
  const crates = await getJson("/api/crates");
  if (!Array.isArray(crates)) return null;
  for (const c of crates) {
    if (!isObj(c) || typeof c["crate"] !== "string") continue;
    const body = await getJson(`/api/crates/${encodeURIComponent(c["crate"])}`);
    const list = isObj(body) && Array.isArray(body["records"]) ? body["records"] : [];
    for (const r of list) {
      if (!isObj(r) || typeof r["id"] !== "string" || r["status"] !== "cleared") continue;
      const kinds = kindsOf(await getJson(`/api/records/${encodeURIComponent(r["id"])}`));
      if (kinds.length > 0) return { id: r["id"], kinds };
    }
  }
  return null;
}

async function greyedCheck(context: BrowserContext): Promise<void> {
  let found: { id: string; kinds: string[] } | null = null;
  try {
    found = await findWithheldRecord();
  } catch (e) {
    record("greyed-lanes", "11.8", "failed", `error looking for a record: ${e instanceof Error ? e.message : String(e)}`);
    return;
  }
  if (found === null) {
    record("greyed-lanes", "11.8", "not-run", "no Cleared_Record with a withheld list exists in the Dev_Server's catalog");
    return;
  }
  const { id, kinds } = found;
  data["greyedRecord"] = { id, withheld: kinds };
  const page = await context.newPage();
  try {
    await page.setViewportSize({ width: SIZES[0].width, height: SIZES[0].height });
    await page.goto(`${ORIGIN}/${hashFor("seance-table", id)}`, { waitUntil: "load", timeout: 30_000 });
    try {
      await page.waitForSelector(".lane-greyed", { timeout: 30_000 });
    } catch {
      /* the checks below say what is missing */
    }
    await sleep(500);
    const lanes = await ev<Array<{ kind: string | null; text: string; hasWave: boolean }>>(
      page,
      `Array.from(document.querySelectorAll(".lane-greyed")).map((el) => ({
        kind: el.getAttribute("data-kind"),
        text: el.textContent || "",
        hasWave: el.querySelector(".lane-wave-draw, canvas, wave, [part='canvases']") !== null,
      }))`,
    );
    data["greyedLanes"] = lanes;
    await guarded("greyed-lane-count", "11.8", async () =>
      lanes.length === kinds.length
        ? { ok: true }
        : { ok: false, reason: `${kinds.length} withheld kinds listed, ${lanes.length} greyed lanes shown` },
    );
    for (const kind of kinds) {
      await guarded(`greyed-lane:${kind}`, "11.8", async () => {
        const lane = lanes.find((l) => l.kind === kind);
        if (lane === undefined) return { ok: false, reason: "no greyed lane for this kind" };
        const problems: string[] = [];
        if (!lane.text.includes(GREYED_NOTE)) problems.push(`text lacks "${GREYED_NOTE}"`);
        if (lane.hasWave) problems.push("a waveform is present");
        return problems.length === 0 ? { ok: true } : { ok: false, reason: problems.join("; ") };
      });
    }
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Check 4: song builder (song-builder task 18.1, requirements R17.5 and R17.9)

const WAV_RATE = 48_000;
const WAV_BITS = 24;
const PEAK_LIMIT_DBFS = -1;

interface WavInfo {
  riff: boolean;
  formatTag: number | null;
  channels: number | null;
  sampleRate: number | null;
  bitsPerSample: number | null;
  dataBytes: number;
  infoIds: string[];
  peakDbfs: number | null;
}

/** A small pure WAV reader: the fmt chunk, the LIST/INFO sub-chunk ids, and the peak of the data chunk. */
function readWav(buf: Buffer): WavInfo {
  const info: WavInfo = {
    riff: buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WAVE",
    formatTag: null,
    channels: null,
    sampleRate: null,
    bitsPerSample: null,
    dataBytes: 0,
    infoIds: [],
    peakDbfs: null,
  };
  if (!info.riff) return info;
  let dataStart = -1;
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    const len = Math.min(size, buf.length - body);
    if (id === "fmt " && len >= 16) {
      info.formatTag = buf.readUInt16LE(body);
      info.channels = buf.readUInt16LE(body + 2);
      info.sampleRate = buf.readUInt32LE(body + 4);
      info.bitsPerSample = buf.readUInt16LE(body + 14);
    } else if (id === "data") {
      dataStart = body;
      info.dataBytes = len;
    } else if (id === "LIST" && len >= 4 && buf.toString("ascii", body, body + 4) === "INFO") {
      let p = body + 4;
      while (p + 8 <= body + len) {
        info.infoIds.push(buf.toString("ascii", p, p + 4));
        const sub = buf.readUInt32LE(p + 4);
        p += 8 + sub + (sub & 1);
      }
    }
    offset = body + size + (size & 1);
  }
  const bits = info.bitsPerSample;
  if (dataStart >= 0 && bits !== null && (bits === 16 || bits === 24 || bits === 32) && info.formatTag !== 3) {
    const bytes = bits / 8;
    const full = 2 ** (bits - 1);
    let peak = 0;
    for (let p = dataStart; p + bytes <= dataStart + info.dataBytes; p += bytes) {
      const v = Math.abs(buf.readIntLE(p, bytes));
      if (v > peak) peak = v;
    }
    info.peakDbfs = peak === 0 ? Number.NEGATIVE_INFINITY : 20 * Math.log10(peak / full);
  }
  return info;
}

/** Aborts every request that is not to the Dev_Server's origin and lists it in `sink`. */
async function guardOrigins(context: BrowserContext, sink: string[]): Promise<void> {
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (url.startsWith(`${ORIGIN}/`) || url === ORIGIN || /^(data|blob|about):/.test(url)) await route.continue();
    else {
      sink.push(url);
      await route.abort("blockedbyclient");
    }
  });
}

async function noSideScroll(page: Page): Promise<{ sw: number; cw: number }> {
  return ev<{ sw: number; cw: number }>(
    page,
    "({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })",
  );
}

async function songBuilderAt(browser: Browser, size: { width: number; height: number }, id: string): Promise<void> {
  const at = `${size.width}x${size.height}`;
  const cid = (name: string): string => `${SONG_PREFIX}${name}@${at}`;
  const run = async (name: string, req: string, fn: () => Promise<{ ok: boolean; reason?: string }>): Promise<void> =>
    guarded(cid(name), req, fn);

  // A fresh context per size: a saved Project from the last size must not carry over.
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, acceptDownloads: true });
  await guardOrigins(context, songBlocked);
  const page = await context.newPage();
  const downloads: Download[] = [];
  page.on("download", (d) => downloads.push(d));
  const sizeData: Record<string, unknown> = {};
  songData[at] = sizeData;
  const phone = size.width <= 720;

  try {
    await page.goto(`${ORIGIN}/${hashFor("seance-table", id)}`, { waitUntil: "load", timeout: 30_000 });
    await page.waitForSelector(".st-play:not([disabled])", { timeout: 60_000 });
    await page.waitForSelector(".ss-tab", { timeout: 20_000 });
    await sleep(500);
    // The pad bank starts empty: fill pads 9 to 16 from the phrase (keys A S D F J K L ;) before the roll is opened.
    await run("pads-filled-from-phrase", "17.5", async () => fillPadsFromPhrase(page));
    // On phones the drum roll and the Pad_Step_Row sit behind the Pads / Drum roll switch.
    if (phone) {
      await page.click("#st-tab-roll");
      await sleep(200);
    }

    await run("scene-strip-8-tabs", "17.5", async () => {
      const n = await ev<number>(page, `document.querySelectorAll("[role='tablist'][aria-label='Scenes'] [role='tab']").length`);
      sizeData["sceneTabs"] = n;
      return n === 8 ? { ok: true } : { ok: false, reason: `${n} scene tabs, expected 8` };
    });

    // Scene A needs sound for the bounce: punch one drum step, then record a pad hit into the Pad_Step_Row.
    await run("scene-a-drum-step", "17.5", async () => {
      await page.locator(".sg-cell").first().click({ timeout: 10_000 });
      await sleep(200);
      return { ok: true };
    });

    await run("pad-1-hit-lands-on-step", "17.5", async () => {
      await page.waitForFunction(
        `document.querySelectorAll(".pb-pad").length === 16 && Array.from(document.querySelectorAll(".pb-pad")).slice(8).every((b) => !b.hasAttribute("data-empty"))`,
        undefined,
        { timeout: 40_000 },
      );
      await page.locator(".st-play").click({ timeout: 10_000 });
      await sleep(400);
      await page.locator(".psr-record").click({ timeout: 10_000 });
      const armed = await ev<string | null>(page, `document.querySelector(".psr-record").getAttribute("aria-pressed")`);
      if (armed !== "true") return { ok: false, reason: `Record is not armed (aria-pressed ${armed})` };
      await page.evaluate("document.activeElement && document.activeElement.blur && document.activeElement.blur()");
      await page.keyboard.press(PAD_KEYS[0]);
      await sleep(500);
      await page.locator(".st-play").click({ timeout: 10_000 });
      await sleep(400);
      const labels = await ev<string[]>(
        page,
        `Array.from(document.querySelectorAll(".psr-cell[data-on='true']")).map((el) => el.getAttribute("aria-label") || "")`,
      );
      sizeData["padStepCellsOn"] = labels;
      const hit = labels.some((l) => new RegExp(`^Bank A pad ${FIRST_KEY_PAD + 1} \\(${PAD_KEYS[0]}\\), step \\d+, on$`).test(l));
      return hit ? { ok: true } : { ok: false, reason: `no step shows Pad 9 (key A) after the hit: ${JSON.stringify(labels)}` };
    });

    await run("scene-b-synth-part-factory-preset", "17.5", async () => {
      await page.locator("#ss-tab-B").click({ timeout: 10_000 });
      await sleep(300);
      const sel = await ev<string | null>(page, `document.querySelector("#ss-tab-B").getAttribute("aria-selected")`);
      if (sel !== "true") return { ok: false, reason: `Scene B is not selected (aria-selected ${sel})` };
      // On phones the synth parts and the Melodic_Roll sit behind the Synths tab.
      if (phone) {
        await page.click("#st-tab-synths");
        await sleep(200);
      }
      await page.getByRole("button", { name: "Add part", exact: true }).click({ timeout: 10_000 });
      await page.waitForSelector(".sp-part", { timeout: 10_000 });
      const before = await ev<string>(page, `document.querySelector(".sp-part select.sp-input").value`);
      // Choose the next Factory_Preset in the Patch list: an option whose text ends "(factory)" other than the current one.
      const target = await ev<{ value: string; text: string } | null>(
        page,
        `(() => {
          const opts = Array.from(document.querySelector(".sp-part select.sp-input").options);
          const o = opts.find((x) => x.text.endsWith("(factory)") && x.value !== ${JSON.stringify(before)});
          return o ? { value: o.value, text: o.text } : null;
        })()`,
      );
      if (target === null) return { ok: false, reason: "no second Factory_Preset in the Patch list" };
      await page.locator(".sp-part select.sp-input").first().selectOption(target.value);
      await sleep(300);
      const after = await ev<string>(page, `document.querySelector(".sp-part select.sp-input").value`);
      const parts = await ev<number>(page, `document.querySelectorAll(".sp-bar .sp-btn[aria-pressed]").length`);
      sizeData["synthPart"] = { before, chose: target, after, partButtons: parts };
      if (after !== target.value) return { ok: false, reason: `Patch is ${after}, expected ${target.value}` };
      return parts >= 1 ? { ok: true } : { ok: false, reason: "no part button after Add part" };
    });

    await run("melodic-roll-note-by-keyboard", "17.5", async () => {
      const cell = page.locator(".mr-cell").first();
      await cell.focus({ timeout: 10_000 });
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      await sleep(300);
      const on = await ev<string[]>(
        page,
        `Array.from(document.querySelectorAll(".mr-cell[data-on='true']")).map((el) => el.getAttribute("aria-label") || "")`,
      );
      sizeData["melodicNotes"] = on;
      return on.length === 1 ? { ok: true } : { ok: false, reason: `${on.length} notes on the roll after Enter, expected 1` };
    });

    // A Song of three Sections: A, B, A.
    await run("song-three-sections-play-in-turn", "17.5", async () => {
      // On phones the Dance_Card sits behind the Dance card tab.
      if (phone) {
        await page.click("#st-tab-dance");
        await sleep(200);
      }
      const dc = page.locator(".dc-bar");
      for (const tab of ["#ss-tab-A", "#ss-tab-B", "#ss-tab-A"]) {
        await page.locator(tab).click({ timeout: 10_000 });
        await sleep(200);
        await dc.getByRole("button", { name: "Add section", exact: true }).click({ timeout: 10_000 });
        await sleep(200);
      }
      const rows = await ev<number>(page, `document.querySelectorAll(".dc-row").length`);
      if (rows !== 3) return { ok: false, reason: `${rows} sections on the Dance_Card, expected 3` };
      await dc.getByRole("button", { name: "Play song", exact: true }).click({ timeout: 10_000 });
      const seen: number[] = [];
      const deadline = Date.now() + 90_000;
      while (Date.now() < deadline && seen.length < 3) {
        const i = await ev<number>(
          page,
          `Array.from(document.querySelectorAll(".dc-row")).findIndex((r) => r.getAttribute("data-playing") === "true" && r.getAttribute("aria-current") === "true")`,
        );
        if (i >= 0 && seen[seen.length - 1] !== i) seen.push(i);
        await sleep(60);
      }
      sizeData["songSectionsLit"] = seen;
      const stop = dc.getByRole("button", { name: "Stop", exact: true });
      if (await stop.isEnabled()) await stop.click({ timeout: 10_000 });
      await sleep(400);
      return seen.length === 3 && seen[0] === 0 && seen[1] === 1 && seen[2] === 2
        ? { ok: true }
        : { ok: false, reason: `sections lit in order: ${JSON.stringify(seen)}, expected [0,1,2]` };
    });

    await run("bounce-scene-a-wav", "17.5", async () => {
      await page.locator("#ss-tab-A").click({ timeout: 10_000 });
      await sleep(300);
      downloads.length = 0;
      await page.getByRole("button", { name: "Bounce scene", exact: true }).click({ timeout: 10_000 });
      await page.locator(".confirm-us__yes").click({ timeout: 10_000 });
      // The progress bar is only on screen while rendering, so watch it from inside the page.
      await page.evaluate(`(() => {
        window.__bmax = 0;
        const read = () => {
          const p = document.querySelector("progress.bounce-dialog__bar");
          if (p && p.value > window.__bmax) window.__bmax = p.value;
        };
        new MutationObserver(read).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["value"] });
        read();
        return true;
      })()`);
      await page.waitForSelector("[class*='bounce-dialog__status--']", { timeout: 180_000 });
      await sleep(800);
      const phaseClass = await ev<string>(page, `document.querySelector("[class*='bounce-dialog__status--']").className`);
      const maxPercent = await ev<number>(page, "window.__bmax");
      const done = phaseClass.includes("bounce-dialog__status--done");
      sizeData["bounce"] = { phaseClass, maxPercentSeen: maxPercent, downloads: downloads.map((d) => d.suggestedFilename()) };
      if (!done) return { ok: false, reason: `the bounce ended in "${phaseClass}", not done` };
      // Done follows the 100 percent step: the reducer sets 100 when the render finishes.
      const wavDownload = downloads.find((d) => d.suggestedFilename().toLowerCase().endsWith(".wav"));
      if (wavDownload === undefined) return { ok: false, reason: "no .wav download arrived" };
      const path = await wavDownload.path();
      const wav = readWav(readFileSync(path));
      sizeData["wav"] = { file: wavDownload.suggestedFilename(), ...wav, peakDbfs: Number.isFinite(wav.peakDbfs) ? wav.peakDbfs : String(wav.peakDbfs) };
      const problems: string[] = [];
      if (!wav.riff) problems.push("not a RIFF/WAVE file");
      if (wav.sampleRate !== WAV_RATE) problems.push(`sample rate ${wav.sampleRate}, expected ${WAV_RATE}`);
      if (wav.bitsPerSample !== WAV_BITS) problems.push(`${wav.bitsPerSample} bits, expected ${WAV_BITS}`);
      if (wav.peakDbfs === null) problems.push("peak could not be measured");
      else if (wav.peakDbfs > PEAK_LIMIT_DBFS) problems.push(`peak ${wav.peakDbfs.toFixed(2)} dBFS is above ${PEAK_LIMIT_DBFS}`);
      if (!wav.infoIds.includes("ICMT")) problems.push(`no ICMT in LIST/INFO (found ${JSON.stringify(wav.infoIds)})`);
      return problems.length === 0 ? { ok: true } : { ok: false, reason: problems.join("; ") };
    });

    await run("no-sideways-scroll", "17.9", async () => {
      const m = await noSideScroll(page);
      sizeData["scroll"] = m;
      return m.sw === m.cw ? { ok: true } : { ok: false, reason: `scrollWidth ${m.sw} differs from clientWidth ${m.cw}` };
    });
  } catch (e) {
    record(cid("section"), "17.5", "failed", `error: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    await context.close().catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// Check 5: the starter (song-builder task 24.2, requirement R22)

/** The starter's real length: the bars of its sections for the record's style (28 for a blues record, 20 otherwise). */
function starterBars(crate: string | undefined): number {
  return starterSections(starterFormOf(crate)).reduce((n, [, bars]) => n + bars, 0);
}
const starterAnnouncement = (bars: number): RegExp => new RegExp(`^Starter summoned: 4 scenes, ${bars} bars`);
const SYNTH_EMPTY = "Add a part to play a spirit as an instrument.";
const DANCE_EMPTY = "Add a section: pick a scene and how many bars.";
const BOUNCE_HINT = "Add a section to the dance card first.";
const MIN_TOUCH = 44;
const PX_TOLERANCE = 0.5;
const VERSION_NAME = /^.+ \u2013 .+ \d+$/;
const CONTROLS = `button, select, input, textarea, a[href], [role='tab'], [role='checkbox']`;

/** Page-side source: every visible control under `scope` that is smaller than 44 x 44 px, and how many were measured. */
function smallControlsSource(scope: string): string {
  return `(() => {
    const seen = new Set();
    const small = [];
    let measured = 0;
    for (const root of Array.from(document.querySelectorAll(${JSON.stringify(scope)}))) {
      for (const el of Array.from(root.querySelectorAll(${JSON.stringify(CONTROLS)}))) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (el.tagName === "INPUT" && el.type === "hidden") continue;
        if (el.closest(".visually-hidden, .sr-only, [hidden]")) continue;
        const cs = getComputedStyle(el);
        // A native radio or checkbox is pressed through the label that wraps it, so the label is its touch target.
        const wrap = el.tagName === "INPUT" && (el.type === "radio" || el.type === "checkbox") ? el.closest("label") : null;
        const r = (wrap || el).getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || cs.visibility === "hidden" || cs.display === "none") continue;
        measured += 1;
        if (r.width < ${MIN_TOUCH - PX_TOLERANCE} || r.height < ${MIN_TOUCH - PX_TOLERANCE}) {
          const name = el.getAttribute("aria-label") || (el.textContent || "").trim().slice(0, 30) || el.className;
          small.push(name + " " + Math.round(r.width * 10) / 10 + "x" + Math.round(r.height * 10) / 10);
        }
      }
    }
    return { measured, small };
  })()`;
}

/** Page-side source: is the first element matching `selector` on screen with a size? */
function visibleSource(selector: string): string {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
  })()`;
}

async function starterAt(browser: Browser, size: { width: number; height: number }, id: string): Promise<void> {
  const at = `${size.width}x${size.height}`;
  const cid = (name: string): string => `${SONG_PREFIX}starter:${name}@${at}`;
  const run = async (name: string, req: string, fn: () => Promise<{ ok: boolean; reason?: string }>): Promise<void> =>
    guarded(cid(name), req, fn);
  const phone = size.width <= 720;

  // A fresh context: nothing saved from an earlier run or size, so the Project starts empty.
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
  await guardOrigins(context, songBlocked);
  const page = await context.newPage();
  const sizeData: Record<string, unknown> = {};
  songData[`starter@${at}`] = sizeData;

  const openTab = async (name: "pads" | "roll" | "synths" | "dance"): Promise<void> => {
    if (!phone) return;
    await page.click(`#st-tab-${name}`, { timeout: 10_000 });
    await sleep(200);
  };
  // The dance card's own button, by its stable attribute. The guide has a step button of a similar name; it only points here.
  const bounceButton = page.locator("button[data-bounce-song]");
  const sleeve = ((await getJson(`/api/records/${encodeURIComponent(id)}`)) as { sleeve?: { crate?: string } }).sleeve;
  const expectedBars = starterBars(sleeve?.crate);
  sizeData["expectedStarterBars"] = { crate: sleeve?.crate ?? null, bars: expectedBars };
  const textOf = (selector: string): Promise<string> =>
    ev<string>(page, `(document.querySelector(${JSON.stringify(selector)}) || { innerText: "" }).innerText`);

  try {
    await page.goto(`${ORIGIN}/${hashFor("seance-table", id)}`, { waitUntil: "load", timeout: 30_000 });
    await page.waitForSelector(".st-play:not([disabled])", { timeout: 60_000 });
    await page.waitForSelector(".ss-tab", { timeout: 20_000 });
    await sleep(500);

    // ---- Before a starter -------------------------------------------------
    await run("before-headings-and-empty-lines", "22.1", async () => {
      await openTab("synths");
      const synths = await textOf(".st-synths-card");
      await openTab("dance");
      const dance = await textOf(".st-dance-card");
      const headings = await ev<string[]>(page, `Array.from(document.querySelectorAll("h2.st-heading")).map((h) => (h.textContent || "").trim())`);
      sizeData["headings"] = headings;
      const missing: string[] = [];
      if (!headings.includes("Spirit synths")) missing.push(`heading "Spirit synths"`);
      if (!headings.includes("The dance card")) missing.push(`heading "The dance card"`);
      if (!synths.includes(SYNTH_EMPTY)) missing.push(`line "${SYNTH_EMPTY}"`);
      if (!dance.includes(DANCE_EMPTY)) missing.push(`line "${DANCE_EMPTY}"`);
      return missing.length === 0 ? { ok: true } : { ok: false, reason: `missing: ${missing.join("; ")}` };
    });

    await run("before-scene-tabs-a-to-h", "22.1", async () => {
      const texts = await ev<string[]>(page, `Array.from(document.querySelectorAll("[role='tablist'][aria-label='Scenes'] [role='tab']")).map((t) => (t.textContent || "").trim())`);
      sizeData["sceneTabTextBefore"] = texts;
      const want = "ABCDEFGH".split("").map((l) => `Scene ${l}`);
      const bad = want.filter((w, i) => !(texts[i] ?? "").includes(w));
      return texts.length === 8 && bad.length === 0
        ? { ok: true }
        : { ok: false, reason: `scene tab text ${JSON.stringify(texts)}, expected ${JSON.stringify(want)}` };
    });

    // Two buttons must not share one accessible name when they do different things: the guide's step button
    // moves focus to the real control, so its name says so, and "Bounce song" names the dance card's button alone.
    await run("bounce-song-accessible-name-is-unique", "22.1", async () => {
      await openTab("dance");
      const named = await page.getByRole("button", { name: "Bounce song", exact: true }).count();
      const guideButton = await page.getByRole("region", { name: "Séance guide" }).getByRole("button", { name: /Bounce song/ }).count();
      sizeData["bounceNames"] = { named, guideButton };
      return named === 1 && guideButton === 1 ? { ok: true } : { ok: false, reason: `${named} buttons are named exactly "Bounce song" (expected 1), ${guideButton} in the guide (expected 1)` };
    });

    await run("before-bounce-song-disabled-with-description", "22.1", async () => {
      await openTab("dance");
      if ((await bounceButton.count()) === 0) return { ok: false, reason: `no "Bounce song" button` };
      const enabled = await bounceButton.isEnabled();
      const describedBy = await bounceButton.getAttribute("aria-describedby");
      const hint = describedBy === null ? "" : await ev<string>(page, `((document.getElementById(${JSON.stringify(describedBy)}) || {}).textContent || "").trim()`);
      sizeData["bounceBefore"] = { enabled, describedBy, hint };
      if (enabled) return { ok: false, reason: `"Bounce song" is enabled before a starter` };
      return hint === BOUNCE_HINT ? { ok: true } : { ok: false, reason: `description is "${hint}", expected "${BOUNCE_HINT}"` };
    });

    // ---- Summon a starter -------------------------------------------------
    await run("summon-announcement", "22.2", async () => {
      await openTab("dance");
      await page.evaluate(`(() => {
        window.__ann = [];
        for (const el of Array.from(document.querySelectorAll("[role='status'][aria-live='polite']"))) {
          new MutationObserver(() => window.__ann.push((el.textContent || "").trim())).observe(el, { subtree: true, childList: true, characterData: true });
        }
        return true;
      })()`);
      await page.locator("[data-dc-starter]").click({ timeout: 10_000 });
      // Scene A of a fresh Project is a snapshot of the table; if it already holds the preselected phrase,
      // the app asks before a starter replaces it (Requirement 19.12). Answer Replace.
      await sleep(300);
      const confirm = page.locator("dialog.dc-dialog[open]");
      const asked = (await confirm.count()) > 0;
      sizeData["starterConfirmAsked"] = asked;
      if (asked) await confirm.getByRole("button", { name: "Replace", exact: true }).click({ timeout: 10_000 });
      await page.waitForFunction(`window.__ann.some((t) => t.startsWith("Starter summoned:"))`, undefined, { timeout: 10_000 });
      const heard = await ev<string[]>(page, `window.__ann.filter((t) => t.startsWith("Starter summoned:"))`);
      sizeData["announcement"] = heard;
      return heard.some((t) => starterAnnouncement(expectedBars).test(t))
        ? { ok: true }
        : { ok: false, reason: `announcement ${JSON.stringify(heard)} does not start "Starter summoned: 4 scenes, ${expectedBars} bars"` };
    });

    await run("summon-six-sections", "22.2", async () => {
      await openTab("dance");
      const rows = await ev<number>(page, `document.querySelectorAll(".dc-row").length`);
      return rows === 6 ? { ok: true } : { ok: false, reason: `${rows} sections on the dance card, expected 6` };
    });

    await run("summon-scene-tabs-a-to-d-filled", "22.2", async () => {
      const empties = await ev<Array<string | null>>(
        page,
        `["A","B","C","D"].map((l) => { const t = document.getElementById("ss-tab-" + l); return t ? t.getAttribute("data-empty") : "missing"; })`,
      );
      sizeData["sceneTabsEmptyAtoD"] = empties;
      return empties.every((e) => e !== "true" && e !== "missing")
        ? { ok: true }
        : { ok: false, reason: `data-empty on scene tabs A to D: ${JSON.stringify(empties)}` };
    });

    await run("summon-bounce-song-enabled", "22.2", async () => {
      await openTab("dance");
      if ((await bounceButton.count()) === 0) return { ok: false, reason: `no "Bounce song" button` };
      return (await bounceButton.isEnabled()) ? { ok: true } : { ok: false, reason: `"Bounce song" is still disabled after the starter` };
    });

    // ---- Section options --------------------------------------------------
    await run("section-2-options-drums-and-fill-toggle", "22.3", async () => {
      await openTab("dance");
      const opener = page.locator(`button[aria-label^="Options for section 2,"]`);
      await opener.click({ timeout: 10_000 });
      await sleep(200);
      const expanded = await opener.getAttribute("aria-expanded");
      if (expanded !== "true") return { ok: false, reason: `Options of section 2 are not open (aria-expanded ${expanded})` };
      const group = page.locator(`[role='group'][aria-label^='Section options,']`);
      const drums = group.getByRole("button", { name: "Drums", exact: true });
      const fill = group.getByRole("button", { name: "Fill on last bar", exact: true });
      const state = async (b: typeof drums): Promise<string | null> => b.getAttribute("aria-pressed");
      const flip = async (b: typeof drums, label: string): Promise<string | null> => {
        const from = await state(b);
        await b.click({ timeout: 10_000 });
        await sleep(200);
        const to = await state(b);
        if (to === from) return `"${label}" did not change (aria-pressed ${from})`;
        await b.click({ timeout: 10_000 });
        await sleep(200);
        const back = await state(b);
        return back === from ? null : `"${label}" did not turn back (aria-pressed ${from}, then ${to}, then ${back})`;
      };
      const problems: string[] = [];
      const drumsProblem = await flip(drums, "Drums");
      if (drumsProblem !== null) problems.push(drumsProblem);
      // Fill on last bar is available only while Drums is on.
      if ((await state(drums)) !== "true") {
        await drums.click({ timeout: 10_000 });
        await sleep(200);
      }
      const fillProblem = await flip(fill, "Fill on last bar");
      if (fillProblem !== null) problems.push(fillProblem);
      sizeData["sectionOptions"] = { drums: await state(drums), fill: await state(fill) };
      await opener.click({ timeout: 10_000 });
      await sleep(200);
      return problems.length === 0 ? { ok: true } : { ok: false, reason: problems.join("; ") };
    });

    // ---- Mutate, Save as new version, Patch browser -----------------------
    // Scene A has no parts after the starter; Scene B has a bass part. Choosing a tab while stopped applies at once.
    const synthSnapshot = (): Promise<string> =>
      ev<string>(
        page,
        `JSON.stringify(Array.from(document.querySelectorAll(".sp-row select, .sp-row input, .sp-row button")).map((el) => el.tagName === "BUTTON" ? el.getAttribute("aria-pressed") : el.value))`,
      );

    await run("mutate-changes-a-control", "22.3", async () => {
      await page.locator("#ss-tab-B").click({ timeout: 10_000 });
      await sleep(300);
      await openTab("synths");
      await page.waitForSelector(".sp-part", { timeout: 10_000 });
      const before = await synthSnapshot();
      let after = before;
      for (let attempt = 0; attempt < 3 && after === before; attempt += 1) {
        await page.getByRole("button", { name: "Mutate", exact: true }).click({ timeout: 10_000 });
        await sleep(250);
        after = await synthSnapshot();
      }
      sizeData["mutate"] = { before, after };
      return after !== before ? { ok: true } : { ok: false, reason: "no synth control changed after pressing Mutate three times" };
    });

    await run("save-as-new-version-name-pattern", "22.3", async () => {
      const selectSel = ".sp-part select.sp-input";
      const optionCount = (): Promise<number> => ev<number>(page, `document.querySelector(${JSON.stringify(selectSel)}).options.length`);
      const before = await optionCount();
      await page.getByRole("button", { name: "Save as new version", exact: true }).click({ timeout: 10_000 });
      await sleep(400);
      const after = await optionCount();
      const chosen = await ev<string>(page, `(() => { const s = document.querySelector(${JSON.stringify(selectSel)}); return s.options[s.selectedIndex].text; })()`);
      sizeData["version"] = { optionsBefore: before, optionsAfter: after, chosen };
      const problems: string[] = [];
      if (after !== before + 1) problems.push(`Patch list went from ${before} to ${after}, expected one more`);
      if (!VERSION_NAME.test(chosen)) problems.push(`name "${chosen}" does not match "<Engine name> \u2013 <name> <number>"`);
      return problems.length === 0 ? { ok: true } : { ok: false, reason: problems.join("; ") };
    });

    await run("patch-browser-factory-audition-focus-return", "22.3", async () => {
      const open = page.getByRole("button", { name: "Patch browser", exact: true });
      await open.click({ timeout: 10_000 });
      await page.waitForSelector("dialog.pbr[open]", { timeout: 10_000 });
      await sleep(200);
      const facts = await ev<{ rows: number; withAudition: number; factoryMarks: number; visible: boolean }>(
        page,
        `(() => {
          const d = document.querySelector("dialog.pbr");
          const rows = Array.from(d.querySelectorAll(".pbr-row"));
          const r = d.getBoundingClientRect();
          return {
            rows: rows.length,
            withAudition: rows.filter((row) => Array.from(row.querySelectorAll("button")).some((b) => (b.textContent || "").trim() === "Audition" && (b.getAttribute("aria-label") || "").startsWith("Audition "))).length,
            factoryMarks: Array.from(d.querySelectorAll(".pbr-marker")).filter((m) => (m.textContent || "").trim() === "Factory").length,
            visible: r.width > 0 && r.height > 0,
          };
        })()`,
      );
      sizeData["patchBrowser"] = facts;
      const problems: string[] = [];
      if (!facts.visible) problems.push("the Patch browser is not visible");
      if (facts.rows === 0) problems.push("no Patches listed");
      if (facts.factoryMarks === 0) problems.push(`no Patch marked "Factory"`);
      if (facts.withAudition !== facts.rows) problems.push(`${facts.withAudition} of ${facts.rows} rows have an "Audition" button`);
      // Pass rules for the open dialog: every control 44 x 44 px, and no sideways scroll behind it.
      const small = await ev<{ measured: number; small: string[] }>(page, smallControlsSource("dialog.pbr"));
      sizeData["patchBrowserControls"] = small;
      if (small.measured === 0) problems.push("no Patch browser controls were measured");
      if (small.small.length > 0) problems.push(`Patch browser controls under 44 x 44 px: ${small.small.slice(0, 5).join(", ")}`);
      await page.locator("dialog.pbr").getByRole("button", { name: "Close", exact: true }).click({ timeout: 10_000 });
      await sleep(300);
      const after = await ev<{ closed: boolean; focus: string }>(
        page,
        `({ closed: !document.querySelector("dialog.pbr[open]") && !document.querySelector("dialog.pbr"), focus: ((document.activeElement && document.activeElement.textContent) || "").trim() })`,
      );
      sizeData["patchBrowserClosed"] = after;
      if (!after.closed) problems.push("the Patch browser did not close");
      if (after.focus !== "Patch browser") problems.push(`focus is on "${after.focus}" after Close, expected "Patch browser"`);
      return problems.length === 0 ? { ok: true } : { ok: false, reason: problems.join("; ") };
    });

    // ---- Pass rules (Requirement 17) --------------------------------------
    await run("panels-visible", "22.4", async () => {
      const problems: string[] = [];
      await openTab("synths");
      for (const [name, sel] of [["Synths panel", ".st-synths-card .sp"], ["Melodic roll", ".st-synths-card .mr"]] as const) {
        if (!(await ev<boolean>(page, visibleSource(sel)))) problems.push(`${name} is not visible`);
      }
      await openTab("dance");
      if (!(await ev<boolean>(page, visibleSource(".st-dance-card .dc-row")))) problems.push("Dance card is not visible");
      // The Patch_Browser was checked visible while it was open.
      return problems.length === 0 ? { ok: true } : { ok: false, reason: problems.join("; ") };
    });

    await run("controls-44px", "22.4", async () => {
      const problems: string[] = [];
      const results: Record<string, { measured: number; small: string[] }> = {};
      for (const tab of ["synths", "dance"] as const) {
        await openTab(tab);
        const r = await ev<{ measured: number; small: string[] }>(page, smallControlsSource(tab === "synths" ? ".st-synths-card" : ".st-dance-card"));
        results[tab] = r;
        if (r.measured === 0) problems.push(`no ${tab} controls were measured`);
        if (r.small.length > 0) problems.push(`${tab} controls under 44 x 44 px: ${r.small.slice(0, 5).join(", ")}`);
      }
      sizeData["controls"] = results;
      return problems.length === 0 ? { ok: true } : { ok: false, reason: problems.join("; ") };
    });

    await run("no-sideways-scroll", "22.4", async () => {
      const m = await noSideScroll(page);
      sizeData["scroll"] = m;
      return m.sw === m.cw ? { ok: true } : { ok: false, reason: `scrollWidth ${m.sw} differs from clientWidth ${m.cw}` };
    });

    await run("roll-scrolls-inside-its-box", "22.5", async () => {
      await openTab("synths");
      const m = await ev<{ overflowX: string; right: number; panelRight: number; sw: number; cw: number; vw: number } | null>(
        page,
        `(() => {
          const box = document.querySelector(".st-synths-card .mr-scroll");
          const panel = document.querySelector(".st-synths-card");
          if (!box || !panel) return null;
          const b = box.getBoundingClientRect();
          return { overflowX: getComputedStyle(box).overflowX, right: b.right, panelRight: panel.getBoundingClientRect().right, sw: box.scrollWidth, cw: box.clientWidth, vw: document.documentElement.clientWidth };
        })()`,
      );
      sizeData["rollBox"] = m;
      if (m === null) return { ok: false, reason: "no Melodic roll scroll box on the page" };
      const problems: string[] = [];
      if (m.overflowX !== "auto") problems.push(`overflow-x is "${m.overflowX}", expected "auto"`);
      if (m.right > m.panelRight + PX_TOLERANCE) problems.push(`the roll box ends at ${m.right}, beyond its panel at ${m.panelRight}`);
      if (size.width <= 360 && m.sw <= m.cw) problems.push(`the roll does not scroll inside its box (scrollWidth ${m.sw}, clientWidth ${m.cw})`);
      return problems.length === 0 ? { ok: true } : { ok: false, reason: problems.join("; ") };
    });

    if (size.width <= 360) {
      await run("patch-select-inside-its-panel", "22.5", async () => {
        await openTab("synths");
        const m = await ev<{ selectRight: number; partRight: number } | null>(
          page,
          `(() => {
            const sel = document.querySelector(".sp-part select.sp-input");
            const part = document.querySelector(".sp-part");
            if (!sel || !part) return null;
            return { selectRight: sel.getBoundingClientRect().right, partRight: part.getBoundingClientRect().right };
          })()`,
        );
        sizeData["patchSelect"] = m;
        if (m === null) return { ok: false, reason: "no Patch select on the page" };
        return m.selectRight <= m.partRight + PX_TOLERANCE
          ? { ok: true }
          : { ok: false, reason: `the Patch select ends at ${m.selectRight}, beyond its panel at ${m.partRight}` };
      });
    }
  } catch (e) {
    record(cid("section"), "22", "failed", `error: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    await context.close().catch(() => undefined);
  }
}

async function songBuilderCheck(browser: Browser, id: string): Promise<void> {
  for (const size of SIZES) await songBuilderAt(browser, size, id);
  for (const size of SIZES) await starterAt(browser, size, id);
  record(
    `${SONG_PREFIX}no-other-host`,
    "17.9",
    songBlocked.length === 0 ? "passed" : "failed",
    songBlocked.length === 0 ? undefined : `${songBlocked.length} request(s) to other hosts were blocked: ${songBlocked.slice(0, 3).join(", ")}`,
  );
}

// ---------------------------------------------------------------------------
// better-songs 17.3: the Song_Page with the Section_Strip and the Passage marks.
//
// Fixture: the Dev_Server has no shared song, and a check must not write one (POST /api/songs). So the page's own
// GET /api/songs/<id> is answered by a route handler with a small schema 2 Project of the pad record: two Scenes
// ("Verse" with a phrase of the voice lane, "Break" with none) and a two-Section song. The record, its stems and the
// audio are the Dev_Server's real ones. A run therefore needs the record's stems to decode (up to 40 s); when they do
// not, the `.pm-layer` check says so and fails rather than passing on a layer that never had a chance to draw.

const BS_PREFIX = "better-songs:";
const BS_OUT_DIR =
  REDIRECT === undefined ? join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "better-songs", "checks") : join(REDIRECT, "better-songs");
const BS_SONG_ID = "AbCdEfGhIjKlMnOp";
const PX_EPS = 0.5;
const bsBlocked: string[] = [];
const bsData: Record<string, unknown> = {};

function bsProject(recordId: string): unknown {
  const verse = { ...emptyScene("Verse"), phrase: { kind: "voice", start: 0.5, end: 2.5 } };
  return {
    format: "gramophantom-project",
    schemaVersion: 2,
    recordId,
    tempo: 90,
    banks: [emptyBank("b1", "Bank A")],
    scenes: [verse, emptyScene("Break"), null, null, null, null, null, null],
    song: [
      { sceneIndex: 0, bars: 4 },
      { sceneIndex: 1, bars: 4 },
    ],
    patches: [],
  };
}

/** Visible controls inside the Song_Page's own article, minus inline links in running text and hidden text. */
const SONG_CONTROLS = `(() => {
  const root = document.querySelector(".sp-page");
  if (!root) return null;
  const out = [];
  for (const el of Array.from(root.querySelectorAll("button, a[href], input, select, textarea, [role='button']"))) {
    if (el.closest(".visually-hidden, .sr-only, [hidden], [inert]")) continue;
    if (el.closest(".sp-credit")) continue; // an inline link in a sentence of credit text
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const label = (el.getAttribute("aria-label") || el.textContent || el.className || el.tagName).trim().slice(0, 40);
    out.push({ label, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 });
  }
  return out;
})()`;

async function betterSongsAt(browser: Browser, size: { width: number; height: number }, recordId: string): Promise<void> {
  const at = `${size.width}x${size.height}`;
  const cid = (name: string): string => `${BS_PREFIX}${name}@${at}`;
  const run = (name: string, req: string, fn: () => Promise<{ ok: boolean; reason?: string }>): Promise<void> => guarded(cid(name), req, fn);

  const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
  await guardOrigins(context, bsBlocked);
  try {
    const page = await context.newPage();
    const body = JSON.stringify({ id: BS_SONG_ID, project: bsProject(recordId) });
    await page.route(`${ORIGIN}/api/songs/${BS_SONG_ID}`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body }),
    );
    await page.goto(`${ORIGIN}/#/song/${BS_SONG_ID}`, { waitUntil: "load", timeout: 30_000 });

    let drawn = false;
    await run("page-drawn", "13.1", async () => {
      await page.waitForSelector(".sp-table .spt-play", { timeout: 30_000 });
      drawn = true;
      return { ok: true };
    });

    // The strip is drawn from the Project alone; the marks need a decoded lane, so wait for the layer, then judge.
    let layer = false;
    try {
      await page.waitForSelector(".pm-layer", { timeout: 40_000, state: "attached" });
      layer = true;
    } catch {
      /* reported below */
    }
    await sleep(500);

    await run("section-strip-present", "11.1, 11.9", async () => {
      const n = await ev<{ strip: number; empty: number; cells: number }>(
        page,
        `({ strip: document.querySelectorAll(".sstrip").length, empty: document.querySelectorAll(".sstrip-empty").length,
           cells: document.querySelectorAll(".sstrip-cell").length })`,
      );
      bsData[`strip@${at}`] = n;
      if (n.strip + n.empty === 0) return { ok: false, reason: "neither .sstrip nor .sstrip-empty is on the page" };
      return n.strip === 1 && n.cells === 2 ? { ok: true } : { ok: false, reason: `expected one .sstrip with 2 cells, found ${JSON.stringify(n)}` };
    });

    await run("passage-marks-present", "12.1, 13.4", async () => {
      const n = await ev<{ layers: number; bands: number; labels: string[] }>(
        page,
        `({ layers: document.querySelectorAll(".pm-layer").length, bands: document.querySelectorAll(".pm-band").length,
           labels: Array.from(document.querySelectorAll(".pm-label")).map((e) => e.textContent) })`,
      );
      bsData[`marks@${at}`] = n;
      if (!layer || n.layers === 0) {
        return { ok: false, reason: `no .pm-layer within 40 s${drawn ? "" : " (the page did not draw)"}: the lanes did not decode, or the lane has no phrase to mark` };
      }
      // One band per decoded lane, each reading "Verse"; "Break" has no phrase and draws none.
      const bad = n.labels.filter((l) => l !== "Verse").length;
      return bad === 0 && n.bands >= 1 ? { ok: true } : { ok: false, reason: `unexpected marks ${JSON.stringify(n)}` };
    });

    await run("no-sideways-page-scroll", "11.9, 17.7", async () => {
      const m = await noSideScroll(page);
      bsData[`scroll@${at}`] = m;
      return m.sw <= m.cw ? { ok: true } : { ok: false, reason: `scrollWidth ${m.sw} exceeds clientWidth ${m.cw}` };
    });

    await run("controls-44px", "13.5, 17.7", async () => {
      const list = await ev<Array<{ label: string; w: number; h: number }> | null>(page, SONG_CONTROLS);
      if (list === null || list.length === 0) return { ok: false, reason: "no controls found in .sp-page" };
      bsData[`controls@${at}`] = list;
      const small = list.filter((c) => c.w + PX_EPS < MIN_TOUCH || c.h + PX_EPS < MIN_TOUCH);
      return small.length === 0
        ? { ok: true }
        : { ok: false, reason: `${small.length} of ${list.length} under ${MIN_TOUCH} x ${MIN_TOUCH}: ${small.slice(0, 4).map((c) => `"${c.label}" ${c.w} x ${c.h}`).join("; ")}` };
    });
  } catch (e) {
    record(cid("section"), "17.7", "failed", `error: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    await context.close().catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// better-songs 23.2: Simple_Arrange and the "Shape it yourself" panel on the Séance table, in Arrange mode.
// A fresh context per size (nothing stored), and the Shape_Flag is removed again before the page is loaded for the check.

const SHAPE_FLAG_KEY = "gramophantom.shape.open";
const ARRANGE_RECORD = "columbia-14093-d-down-home-blues";

/** Visible controls of the Simple_Arrange row and the panel header, with their sizes. */
const ARRANGE_CONTROLS = `(() => {
  const out = [];
  const roots = [".st-arrange-primary", ".st-shape-heading"];
  for (const sel of roots) {
    const root = document.querySelector(sel);
    if (!root) { out.push({ label: "missing " + sel, w: 0, h: 0 }); continue; }
    for (const el of Array.from(root.querySelectorAll("button, a[href], input, select, textarea, [role='button']"))) {
      if (el.closest("[hidden], [inert]")) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === "none" || cs.visibility === "hidden" || (r.width === 0 && r.height === 0)) continue;
      const label = (el.getAttribute("aria-label") || el.textContent || el.className).trim().slice(0, 40);
      out.push({ label, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 });
    }
  }
  return out;
})()`;

const HEADER_STATE = `(() => {
  const h = document.querySelector(".st-shape-header");
  return h ? h.getAttribute("aria-expanded") : null;
})()`;

async function arrangeAt(browser: Browser, size: { width: number; height: number }, recordId: string): Promise<void> {
  const at = `${size.width}x${size.height}`;
  const cid = (name: string): string => `${BS_PREFIX}arrange:${name}@${at}`;
  const run = (name: string, req: string, fn: () => Promise<{ ok: boolean; reason?: string }>): Promise<void> => guarded(cid(name), req, fn);

  const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
  await guardOrigins(context, bsBlocked);
  try {
    const page = await context.newPage();
    const openArrange = async (): Promise<void> => {
      await page.goto(`${ORIGIN}/${hashFor("seance-table", recordId)}`, { waitUntil: "load", timeout: 30_000 });
      await page.waitForSelector(".st-play:not([disabled])", { timeout: 60_000 });
      await page.getByRole("tab", { name: "Arrange", exact: true }).click({ timeout: 10_000 });
      await page.waitForSelector(".st-arrange-primary", { timeout: 20_000 });
      await sleep(300);
    };

    // Reset the stored flag, then load afresh so the default-closed state is what is checked.
    await page.goto(`${ORIGIN}/`, { waitUntil: "load", timeout: 30_000 });
    await page.evaluate(`localStorage.removeItem(${JSON.stringify(SHAPE_FLAG_KEY)})`);
    await openArrange();

    await run("header-starts-closed", "15.1, 17.3", async () => {
      const state = await ev<string | null>(page, HEADER_STATE);
      return state === "false" ? { ok: true } : { ok: false, reason: `aria-expanded is ${JSON.stringify(state)} on first load, expected "false"` };
    });

    // The Program card only draws once the song has a Section: summon the starter (the Simple_Arrange primary button).
    await run("starter-summoned", "17.3", async () => {
      await page.locator(".st-arrange-primary [data-dc-starter]").click({ timeout: 10_000 });
      await sleep(300);
      const confirm = page.locator("dialog.dc-dialog[open]");
      if ((await confirm.count()) > 0) await confirm.getByRole("button", { name: "Replace", exact: true }).click({ timeout: 10_000 });
      await page.waitForSelector(".st-arrange-primary [data-play-song]", { timeout: 15_000 });
      return { ok: true };
    });

    const phase = async (name: "closed" | "open"): Promise<void> => {
      await run(`${name}:no-sideways-page-scroll`, "17.1, 17.7", async () => {
        const m = await noSideScroll(page);
        bsData[`arrange-scroll-${name}@${at}`] = m;
        return m.sw <= m.cw ? { ok: true } : { ok: false, reason: `scrollWidth ${m.sw} exceeds clientWidth ${m.cw}` };
      });
      await run(`${name}:controls-44px`, "17.3", async () => {
        const list = await ev<Array<{ label: string; w: number; h: number }>>(page, ARRANGE_CONTROLS);
        bsData[`arrange-controls-${name}@${at}`] = list;
        if (list.length === 0 || list.some((c) => c.label.startsWith("missing "))) return { ok: false, reason: `controls not found: ${JSON.stringify(list)}` };
        const small = list.filter((c) => c.w + PX_EPS < MIN_TOUCH || c.h + PX_EPS < MIN_TOUCH);
        return small.length === 0
          ? { ok: true }
          : { ok: false, reason: `${small.length} of ${list.length} under ${MIN_TOUCH} x ${MIN_TOUCH}: ${small.map((c) => `"${c.label}" ${c.w} x ${c.h}`).join("; ")}` };
      });
    };

    await phase("closed");

    // Keyboard: Tab from the primary button until the header has focus, then read its focus outline.
    await run("closed:header-reachable-by-tab-with-focus-outline", "15.8, 17.3", async () => {
      await page.locator(".st-arrange-primary button").first().focus();
      let reached = false;
      let presses = 0;
      for (; presses < 20 && !reached; presses++) {
        await page.keyboard.press("Tab");
        reached = await ev<boolean>(page, `document.activeElement !== null && document.activeElement.classList.contains("st-shape-header")`);
      }
      if (!reached) return { ok: false, reason: "the header did not take focus within 20 Tab presses" };
      const o = await ev<{ style: string; width: string }>(
        page,
        `(() => { const cs = getComputedStyle(document.activeElement); return { style: cs.outlineStyle, width: cs.outlineWidth }; })()`,
      );
      bsData[`arrange-focus@${at}`] = { tabs: presses, ...o };
      return o.style !== "none" && parseFloat(o.width) > 0
        ? { ok: true }
        : { ok: false, reason: `focused header has outline-style ${o.style}, outline-width ${o.width}` };
    });

    await run("enter-opens-panel", "15.8, 17.3", async () => {
      await page.keyboard.press("Enter");
      await sleep(400);
      const state = await ev<string | null>(page, HEADER_STATE);
      return state === "true" ? { ok: true } : { ok: false, reason: `after Enter aria-expanded is ${JSON.stringify(state)}, expected "true"` };
    });

    await phase("open");

    await run("open:program-card-scrolls-inside-itself", "17.1", async () => {
      const m = await ev<{ found: boolean; overflowX: string; sw: number; cw: number; vw: number; right: number } | null>(
        page,
        `(() => {
          const el = document.querySelector(".st-shape-body .pg-card");
          if (!el) return null;
          const cs = getComputedStyle(el);
          return { found: true, overflowX: cs.overflowX, sw: el.scrollWidth, cw: el.clientWidth, vw: document.documentElement.clientWidth,
                   right: Math.round(el.getBoundingClientRect().right) };
        })()`,
      );
      if (m === null) return { ok: false, reason: "no .pg-card inside the open panel" };
      bsData[`arrange-card@${at}`] = m;
      if (m.overflowX !== "auto" && m.overflowX !== "scroll") return { ok: false, reason: `the card's overflow-x is ${m.overflowX}, expected auto or scroll` };
      if (m.right > m.vw + PX_EPS) return { ok: false, reason: `the card's right edge ${m.right} is past the viewport ${m.vw}` };
      const page2 = await noSideScroll(page);
      return page2.sw <= page2.cw ? { ok: true } : { ok: false, reason: `the page scrolls sideways (${page2.sw} > ${page2.cw})` };
    });

    await run("enter-closes-panel", "15.8, 17.3", async () => {
      await page.locator(".st-shape-header").focus();
      await page.keyboard.press("Enter");
      await sleep(400);
      const state = await ev<string | null>(page, HEADER_STATE);
      return state === "false" ? { ok: true } : { ok: false, reason: `after a second Enter aria-expanded is ${JSON.stringify(state)}, expected "false"` };
    });
  } catch (e) {
    record(cid("section"), "17.3", "failed", `error: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    await context.close().catch(() => undefined);
  }
}

async function betterSongsCheck(browser: Browser, recordId: string): Promise<void> {
  for (const size of [SIZES[2], SIZES[1], SIZES[0]]) await betterSongsAt(browser, size, recordId);
  for (const size of [SIZES[2], SIZES[1], SIZES[0]]) await arrangeAt(browser, size, ARRANGE_RECORD);
  record(
    `${BS_PREFIX}no-other-host`,
    "17.7",
    bsBlocked.length === 0 ? "passed" : "failed",
    bsBlocked.length === 0 ? undefined : `${bsBlocked.length} request(s) to other hosts were blocked: ${bsBlocked.slice(0, 3).join(", ")}`,
  );
}

// ---------------------------------------------------------------------------

const USAGE = `Browser check. Drives the installed Edge against the running Dev_Server at ${ORIGIN}; it starts no server.

  npx tsx scripts/check-browser.ts        (or: npm run check:browser)

Writes .kiro/specs/shop-redesign/checks/results.json and .kiro/specs/song-builder/checks/results.json.
  npx tsx scripts/check-browser.ts --only better-songs   just the Song_Page checks (.kiro/specs/better-songs/checks/results.json)
Exit code: 0 all passed, 1 a check failed or could not run, 2 the Dev_Server is not reachable.`;

async function main(): Promise<number> {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  if (process.argv.includes("--only") && process.argv[process.argv.indexOf("--only") + 1] === "first-visit") {
    return runFirstVisitChecks();
  }
  // the-program (task 16.1): its own checks, written only to .kiro/specs/the-program/checks/results.json.
  if (process.argv.includes("--only") && process.argv[process.argv.indexOf("--only") + 1] === "the-program") {
    return runProgramChecks();
  }
  mkdirSync(OUT_DIR, { recursive: true });

  const unreachable = await reachable();
  if (unreachable !== null) {
    const message = `The browser check did not run: the Dev_Server at ${ORIGIN} is not reachable (${unreachable}). Start it yourself; this script starts no server.`;
    console.error(message);
    record("dev-server-reachable", "11.9", "not-run", message);
    record(`${SONG_PREFIX}dev-server-reachable`, "17.7", "not-run", message);
    writeResults({ reachable: false });
    return 2;
  }

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
    const context = await browser.newContext({ viewport: { width: SIZES[0].width, height: SIZES[0].height } });
    await guardOrigins(context, blocked);

    const sections: Array<[string, () => Promise<void>]> = [
      ["screens", () => screensCheck(context, PAD_RECORD)],
      ["pads", () => padsCheck(context, PAD_RECORD)],
      ["greyed", () => greyedCheck(context)],
      ["song-builder", () => songBuilderCheck(browser as Browser, PAD_RECORD)],
      ["better-songs", () => betterSongsCheck(browser as Browser, PAD_RECORD)],
    ];
    // `--only better-songs` runs just the Song_Page checks (better-songs 17.3).
    const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : undefined;
    if (only === "better-songs") sections.splice(0, sections.length - 1);
    for (const [name, run] of sections) {
      try {
        await run();
      } catch (e) {
        record(`section:${name}`, "11", "failed", `error: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    await context.close();
  } catch (e) {
    record("browser-launch", "11.1", "failed", `could not launch Edge: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    if (browser !== null) await browser.close().catch(() => undefined);
  }

  if (blocked.length > 0) console.log(`Blocked ${blocked.length} request(s) to other origins.`);
  writeResults({ reachable: true, record: PAD_RECORD });
  const bad = checks.filter((c) => c.status !== "passed").length;
  console.log(bad === 0 ? "All checks passed." : `${bad} check(s) failed or did not run. See ${join(OUT_DIR, "results.json")}.`);
  return bad === 0 ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    console.error(`The browser check failed: ${e instanceof Error ? e.message : String(e)}`);
    try {
      record("script", "11", "failed", e instanceof Error ? e.message : String(e));
      writeResults({});
    } catch {
      /* nothing more to do */
    }
    process.exitCode = 1;
  },
);
