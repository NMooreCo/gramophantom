// Layout check for the séance workspace, in a real browser (Edge through playwright-core).
//   npx tsx scripts/check-seance-layout.ts
// It needs the Dev_Server on http://localhost:5173 (it starts none), opens only that origin, and
// writes screenshots and seance-layout.json under .kiro/specs/shop-redesign/checks/ and nothing else.
// Exit code: 0 all checks passed; 1 a check failed; 2 the Dev_Server is not reachable.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import type { Page } from "playwright-core";

const ORIGIN = "http://localhost:5173";
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "shop-redesign", "checks");

const RECORDS = [
  { short: "drunkards-dream", id: "columbia-15035-d-drunkards-dream" },
  { short: "down-home-blues", id: "columbia-14093-d-down-home-blues" },
  { short: "silver-threads", id: "columbia-405-d-silver-threads-among-the-gold" },
] as const;

const SIZES = [
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 360, height: 780 },
] as const;

interface Check {
  id: string;
  status: "passed" | "failed";
  detail: string;
}
const checks: Check[] = [];
function record(id: string, ok: boolean, detail: string): void {
  checks.push({ id, status: ok ? "passed" : "failed", detail });
  console.log(`${ok ? "PASSED " : "FAILED "} ${id}: ${detail}`);
}

const FLASH_KEY_A = "(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); const on = document.querySelectorAll('.pad[data-flash=true]').length; window.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true })); return on; })()";

const MEASURE = `(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { top: b.top + scrollY, bottom: b.bottom + scrollY, left: b.left, right: b.right, width: b.width, height: b.height }; };
  const lanes = [...document.querySelectorAll(".lane")].map((el) => {
    const ct = el.querySelector(".lane-controls");
    return { kind: el.dataset.lane, greyed: el.classList.contains("lane-greyed"), ...r(el), head: r(el.querySelector(".lane-head")).width, wave: r(el.querySelector(".lane-wave")).width,
      headHeight: r(el.querySelector(".lane-head")).height, waveHeight: r(el.querySelector(".lane-wave")).height,
      titleTop: r(el.querySelector(".lane-title")).top, controlsTop: ct ? r(ct).top : null };
  });
  const tbar = document.querySelector(".st-transport");
  const transportH = tbar ? tbar.getBoundingClientRect().height : 0;
  const transportRows = tbar ? new Set([...tbar.children].filter((c) => c.getBoundingClientRect().width > 1).map((c) => Math.round(c.getBoundingClientRect().top / 8))).size : 0;
  const smallTargets = [...document.querySelectorAll(".st-ready button, .st-ready a[href], .st-ready input")].filter((el) => { const b = el.getBoundingClientRect(); return b.width > 1 && b.height > 1 && (b.width < 44 || b.height < 44); }).map((el) => (el.getAttribute("aria-label") || el.textContent || el.className).trim().slice(0, 24) + " " + Math.round(el.getBoundingClientRect().width) + "x" + Math.round(el.getBoundingClientRect().height));
  const scrollers = [];
  for (const el of document.querySelectorAll(".st-ready *, .st-ready")) {
    const cs = getComputedStyle(el);
    if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) scrollers.push(el.className || el.tagName);
  }
  const pads = [...document.querySelectorAll(".pad")].map(r);
  const cells = [...document.querySelectorAll(".sg-cell")].map((el) => ({ ...r(el), bg: getComputedStyle(el).backgroundColor, bw: getComputedStyle(el).borderTopWidth }));
  const tr = document.querySelector(".st-transport");
  return {
    lanes, scrollers, pads, cells, transportH, transportRows, smallTargets,
    pageW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
    pageH: document.documentElement.scrollHeight, innerH: innerHeight,
    transportPos: tr ? getComputedStyle(tr).position : null,
    header: document.querySelector(".phrase-head")?.textContent ?? null,
    padWaves: document.querySelectorAll(".pad-wave polyline").length,
    padGlow: document.querySelector(".pad-grid")?.getAttribute("style") ?? null,
    greyNotes: [...document.querySelectorAll(".lane-greyed .lane-greyed-note")].map((e) => e.textContent),
    stepsTop: r(document.querySelector(".st-grid-card")).top, padsTop: r(document.querySelector(".st-pads-card")).top,
    lanesBottom: Math.max(...[...document.querySelectorAll(".lane")].map((el) => r(el).bottom)),
  };
})()`;

type Measured = {
  lanes: { kind: string; greyed: boolean; top: number; bottom: number; left: number; right: number; width: number; height: number; head: number; wave: number; headHeight: number; waveHeight: number; titleTop: number | null; controlsTop: number | null }[];
  transportH: number;
  transportRows: number;
  smallTargets: string[];
  scrollers: string[];
  pads: { top: number; left: number; width: number; height: number }[];
  cells: { top: number; left: number; right: number; width: number; height: number; bg: string; bw: string }[];
  pageW: number;
  clientW: number;
  pageH: number;
  innerH: number;
  transportPos: string | null;
  header: string | null;
  padWaves: number;
  padGlow: string | null;
  greyNotes: string[];
  stepsTop: number;
  padsTop: number;
  lanesBottom: number;
};

async function open(page: Page, id: string): Promise<void> {
  await page.goto("about:blank");
  await page.goto(`${ORIGIN}/#/record/${encodeURIComponent(id)}/seance`, { waitUntil: "load", timeout: 30_000 });
  await page.waitForSelector(".pad", { timeout: 20_000 });
  await page.waitForSelector(".st-play:not([disabled])", { timeout: 30_000 });
  // Let the waveforms and the preselected phrase draw.
  await page.waitForFunction(`document.querySelectorAll(".pad-wave polyline").length >= 8 || (document.querySelector(".phrase-head")?.textContent ?? "").includes("none yet")`, undefined, { timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(1200);
}

async function main(): Promise<void> {
  try {
    const res = await fetch(ORIGIN);
    if (!res.ok) throw new Error(String(res.status));
  } catch {
    console.error(`Dev_Server not reachable at ${ORIGIN}`);
    process.exit(2);
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const blocked: string[] = [];
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const data: Record<string, unknown> = {};
  try {
    for (const size of SIZES) {
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
      await context.route("**/*", async (route) => {
        const url = route.request().url();
        if (url.startsWith(ORIGIN) || url.startsWith("data:") || url.startsWith("blob:")) await route.continue();
        else {
          blocked.push(url);
          await route.abort();
        }
      });
      const page = await context.newPage();
      for (const rec of RECORDS) {
        const tag = `${rec.short}@${size.width}x${size.height}`;
        try {
          await open(page, rec.id);
          const m = (await page.evaluate(MEASURE)) as Measured;
          data[tag] = { lanes: m.lanes.map((l) => `${l.kind}:${Math.round(l.height)}`), header: m.header, pageH: m.pageH, lanesBottom: Math.round(m.lanesBottom), greyNotes: m.greyNotes };
          const desktop = size.width >= 1024;
          const phone = size.width <= 720;

          record(`no-sideways-scroll:${tag}`, m.pageW === m.clientW, `scrollWidth ${m.pageW}, clientWidth ${m.clientW}`);
          record(`no-inner-scroll:${tag}`, m.scrollers.length === 0, m.scrollers.length === 0 ? "no scroll box inside the workspace" : m.scrollers.join(", "));
          record(`transport-sticky:${tag}`, m.transportPos === "sticky", `position ${m.transportPos}`);

          const toggle = await page.locator(".lane .st-toggle").first().boundingBox();
          record(`toggle-size:${tag}`, toggle !== null && (size.width > 720 ? Math.round(toggle.width) === 32 && Math.round(toggle.height) === 32 : toggle.width >= 44 && toggle.height >= 44), `first toggle ${Math.round(toggle?.width ?? 0)} x ${Math.round(toggle?.height ?? 0)}`);

          const stems = m.lanes.length;
          record(`lanes-present:${tag}`, stems >= 2 && m.lanes.some((l) => l.kind === "original"), `${stems} lanes: ${m.lanes.map((l) => l.kind).join(", ")}`);
          if (desktop) {
            const heights = m.lanes.map((l) => Math.round(l.height));
            record(`lane-height-72:${tag}`, heights.every((h) => h === 72), `heights ${heights.join(", ")}`);
            record(`lane-head-224:${tag}`, m.lanes.every((l) => Math.abs(l.head - 224) <= 1), `heads ${m.lanes.map((l) => Math.round(l.head)).join(", ")}; wave ${Math.round(m.lanes[0]?.wave ?? 0)}`);
            record(`lanes-in-first-screen:${tag}`, m.lanesBottom <= m.innerH, `last lane ends at ${Math.round(m.lanesBottom)} of ${m.innerH}`);
          } else if (!phone) {
            record(`lane-min-height:${tag}`, m.lanes.every((l) => l.height >= 72), `heights ${m.lanes.map((l) => Math.round(l.height)).join(", ")}`);
          }
          if (phone) {
            // Head row above a full-width waveform about 56 px tall, for every lane, greyed ones included.
            const shaped = m.lanes.every((l) => l.wave >= size.width - 48 && Math.abs(l.waveHeight - 56) <= 2 && l.headHeight >= 44 && l.headHeight <= 56);
            record(`phone-lane-shape:${tag}`, shaped, m.lanes.map((l) => `${l.kind}: head ${Math.round(l.headHeight)}, wave ${Math.round(l.wave)} x ${Math.round(l.waveHeight)}`).join("; "));
            record(`phone-head-one-row:${tag}`, m.lanes.every((l) => l.titleTop !== null && l.controlsTop !== null && Math.abs(l.titleTop - l.controlsTop) < 24), "title and controls share one row");
            record(`phone-transport-compact:${tag}`, m.transportH <= 64 && m.transportRows === 1, `transport ${Math.round(m.transportH)} px tall, ${m.transportRows} row(s)`);
            record(`phone-touch-targets:${tag}`, m.smallTargets.length === 0, m.smallTargets.length === 0 ? "every visible button and slider is at least 44 px" : m.smallTargets.join(", "));
          }
          record(`greyed-same-height-labelled:${tag}`, m.lanes.filter((l) => l.greyed).every((l) => (desktop ? Math.round(l.height) === 72 : phone ? l.waveHeight >= 54 : l.height >= 72)) && m.greyNotes.every((n) => n === "didn't separate cleanly yet"), `${m.greyNotes.length} greyed lane(s)`);

          const lefts = new Set(m.pads.map((p) => Math.round(p.left)));
          const tops = new Set(m.pads.map((p) => Math.round(p.top)));
          record(`pads-4x2-${phone ? "64" : "88"}:${tag}`, m.pads.length === 8 && lefts.size === 4 && tops.size === 2 && m.pads.every((p) => p.height >= (phone ? 64 : 88)), `${m.pads.length} pads, ${lefts.size} columns, ${tops.size} rows, min height ${Math.min(...m.pads.map((p) => p.height))}`);
          record(`pad-waves:${tag}`, m.padWaves === 8, `${m.padWaves} mini waveforms; ${m.padGlow ?? "no glow"}`);
          record(`phrase-header:${tag}`, m.header !== null && /^Phrase: .+, \d+\.\d to \d+\.\d s\. Drag on any lane to change it$/.test(m.header), m.header ?? "missing");
          record(`order-lanes-pads-steps:${tag}`, m.padsTop >= m.lanesBottom && m.stepsTop > m.padsTop, `lanes end ${Math.round(m.lanesBottom)}, pads ${Math.round(m.padsTop)}, steps ${Math.round(m.stepsTop)}`);

          const cw = m.cells.map((c) => c.width);
          const ch = m.cells.map((c) => c.height);
          record(`step-cells:${tag}`, m.cells.length === 80 && Math.min(...cw) >= 40 && ch.every((h) => Math.round(h) === (phone ? 44 : 32)) && m.cells.every((c) => c.bw === "1px"), `80 cells expected, ${m.cells.length}; width ${Math.round(Math.min(...cw))} to ${Math.round(Math.max(...cw))}, height ${Math.min(...ch)} to ${Math.max(...ch)}, border ${m.cells[0]?.bw}`);
          record(`step-cells-inside:${tag}`, m.cells.every((c) => c.left >= 0 && c.right <= size.width), `rightmost ${Math.round(Math.max(...m.cells.map((c) => c.right)))} of ${size.width}`);
          const bgs = new Set(m.cells.map((c) => c.bg));
          record(`beat-groups-shaded:${tag}`, bgs.size === 2, `${bgs.size} cell fills`);
          if (desktop) {
            const rows = new Set(m.cells.map((c) => Math.round(c.top))).size;
            record(`step-grid-one-row-of-16:${tag}`, rows === 5, `${rows} cell rows`);
          }

          await page.screenshot({ path: join(OUT_DIR, `seance-${rec.short}-${size.width}x${size.height}.png`), fullPage: false });
          await page.screenshot({ path: join(OUT_DIR, `seance-${rec.short}-${size.width}x${size.height}-full.png`), fullPage: true });

          if (phone && rec === RECORDS[0]) {
            const hiddenBefore = !(await page.getByRole("button", { name: "Tap tempo" }).isVisible());
            await page.getByRole("button", { name: "More", exact: true }).click();
            const tap = await page.getByRole("button", { name: "Tap tempo" }).boundingBox();
            const vol = await page.getByRole("slider", { name: "Master volume" }).boundingBox();
            const offer = await page.getByRole("link", { name: "Leave an offering" }).boundingBox();
            await page.screenshot({ path: join(OUT_DIR, `seance-${rec.short}-${size.width}x${size.height}-more.png`), fullPage: false });
            const inView = (b: { x: number; y: number; width: number; height: number } | null): boolean => b !== null && b.x >= 0 && b.x + b.width <= size.width && b.y >= 0 && b.y + b.height <= size.height && b.height >= 44;
            record(`phone-more-panel:${tag}`, hiddenBefore && inView(tap) && inView(vol) && inView(offer), `closed hides Tap tempo: ${hiddenBefore}; open shows Tap tempo, Master volume and Leave an offering in view at 44 px or more`);
            await page.keyboard.press("Escape");
            record(`phone-more-escape:${tag}`, !(await page.getByRole("button", { name: "Tap tempo" }).isVisible()), "Escape closes the panel");
          }

          // Behaviour at the main size on the first record only, to keep the run short.
          if (size.width === 1280 && rec === RECORDS[0]) {
            const before = m.header;
            await page.getByRole("button", { name: "Later by 0.1 seconds" }).click();
            await page.waitForTimeout(300);
            const after = await page.locator(".phrase-head").textContent();
            record(`nudge-changes-phrase:${tag}`, after !== before || before === null, `${before} -> ${after}`);
            await page.getByRole("button", { name: "Earlier by 0.1 seconds" }).click();

            // Pad flash: the flag is set in the same event turn as the key press.
            const flashed = (await page.evaluate(FLASH_KEY_A)) as number;
            record(`pad-flash:${tag}`, flashed === 1, `${flashed} pad(s) flashing right after key A`);

            await page.getByRole("button", { name: "Play", exact: true }).click();
            await page.waitForTimeout(900);
            const playing = await page.locator(".sg-cell[data-playing='true']").count();
            const scrollY = (await page.evaluate("(window.scrollTo(0, document.documentElement.scrollHeight), window.scrollY)")) as number;
            const top = (await page.evaluate("document.querySelector(\".st-transport\").getBoundingClientRect().top")) as number;
            await page.screenshot({ path: join(OUT_DIR, `seance-${rec.short}-${size.width}x${size.height}-playing.png`), fullPage: false });
            await page.evaluate("window.scrollTo(0, 0)");
            await page.getByRole("button", { name: "Stop", exact: true }).click();
            record(`step-column-highlight:${tag}`, playing === 5, `${playing} cells marked while playing (a column is 5)`);
            record(`transport-stays-on-scroll:${tag}`, scrollY > 0 && Math.abs(top) < 1, `scrolled to ${scrollY}, transport top ${Math.round(top)}`);
          }
        } catch (e) {
          record(`run:${tag}`, false, e instanceof Error ? e.message : String(e));
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  record("only-own-origin", blocked.length === 0, blocked.length === 0 ? "no request left the origin" : blocked.slice(0, 5).join(", "));
  const failed = checks.filter((c) => c.status === "failed").length;
  writeFileSync(join(OUT_DIR, "seance-layout.json"), JSON.stringify({ origin: ORIGIN, at: new Date().toISOString(), summary: { total: checks.length, passed: checks.length - failed, failed }, checks, data }, null, 2));
  console.log(`\n${checks.length - failed} of ${checks.length} passed`);
  process.exit(failed === 0 ? 0 : 1);
}

void main();
