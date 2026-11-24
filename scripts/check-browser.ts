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

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, Page } from "playwright-core";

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

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "shop-redesign", "checks");

// ---------------------------------------------------------------------------
// Results

type Status = "passed" | "failed" | "not-run";

interface CheckResult {
  id: string;
  requirement: string;
  status: Status;
  reason?: string;
}

const checks: CheckResult[] = [];
const blocked: string[] = [];
const data: Record<string, unknown> = {};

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

function writeResults(extra: Record<string, unknown>): void {
  mkdirSync(OUT_DIR, { recursive: true });
  const failed = checks.filter((c) => c.status === "failed").length;
  const notRun = checks.filter((c) => c.status === "not-run").length;
  const body = {
    origin: ORIGIN,
    at: new Date().toISOString(),
    summary: { total: checks.length, passed: checks.length - failed - notRun, failed, notRun },
    checks,
    blockedRequests: blocked,
    ...extra,
    data,
  };
  writeFileSync(join(OUT_DIR, "results.json"), `${JSON.stringify(body, null, 2)}\n`, "utf8");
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
  "seance-table": ".pad",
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

const READ_PADS = `Array.from(document.querySelectorAll(".pad")).map((b) => b.getAttribute("data-state"))`;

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
        `window.__gpTable && document.querySelectorAll(".pad").length === 8 &&
          Array.from(document.querySelectorAll(".pad")).every((b) => b.getAttribute("data-state") === "ready") &&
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

    await guarded("pads-ready-before-input", "11.6", async () => {
      const states = await ev<Array<string | null>>(page, READ_PADS);
      data["padStatesBeforeInput"] = states;
      const ok = ready && states.length === 8 && states.every((s) => s === "ready");
      return ok ? { ok: true } : { ok: false, reason: `pad states: ${JSON.stringify(states)}${ready ? "" : " (table not ready in 40 s)"}` };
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
          if (mode === "click") await page.locator(".pad").nth(i).click({ timeout: 10_000 });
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
            after.lastIndex === i &&
            (after.lastOutputPeak > SILENT || after.lastBufferPeak > SILENT);
          hits.push({
            pad: i,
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

async function main(): Promise<number> {
  mkdirSync(OUT_DIR, { recursive: true });

  const unreachable = await reachable();
  if (unreachable !== null) {
    const message = `The browser check did not run: the Dev_Server at ${ORIGIN} is not reachable (${unreachable}). Start it yourself; this script starts no server.`;
    console.error(message);
    record("dev-server-reachable", "11.9", "not-run", message);
    writeResults({ reachable: false });
    return 2;
  }

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
    const context = await browser.newContext({ viewport: { width: SIZES[0].width, height: SIZES[0].height } });
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.startsWith(`${ORIGIN}/`) || url === ORIGIN || /^(data|blob|about):/.test(url)) await route.continue();
      else {
        blocked.push(url);
        await route.abort("blockedbyclient");
      }
    });

    const sections: Array<[string, () => Promise<void>]> = [
      ["screens", () => screensCheck(context, PAD_RECORD)],
      ["pads", () => padsCheck(context, PAD_RECORD)],
      ["greyed", () => greyedCheck(context)],
    ];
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
