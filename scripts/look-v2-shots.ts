// Look v2 screenshots (shop-redesign "Look v2" tasks). Drives the installed Edge through playwright-core
// against the running Dev_Server at http://localhost:5173 (no browser download, no server started).
//
//   npx tsx scripts/look-v2-shots.ts            all screens, three sizes, three records
//   npx tsx scripts/look-v2-shots.ts floor      only the screens whose name starts with "floor"
//
//   npx tsx scripts/look-v2-shots.ts --only song-builder
//                                               only the song-builder shots (Synths + Melodic_Roll, Dance_Card,
//                                               Bounce dialog) at three sizes on columbia-14093-d-down-home-blues
//
// Default mode writes .kiro/specs/shop-redesign/checks/look-v2-<screen>-<size>.png and nothing else.
// "--only song-builder" writes only .kiro/specs/song-builder/checks/ (song-builder-<shot>-<size>.png,
// song-builder-summary.json and .md with the measurements and pass or fail) and never creates or writes the
// shop-redesign folder. Both modes abort any request to another origin.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ORIGIN = "http://localhost:5173";
const SIZES = [
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 360, height: 780 },
] as const;
const RECORDS = [
  { slug: "down-home-blues", id: "columbia-14093-d-down-home-blues" },
  { slug: "cecilia", id: "columbia-425-d-cecilia" },
  { slug: "silver-threads", id: "columbia-405-d-silver-threads-among-the-gold" },
] as const;

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "shop-redesign", "checks");
const only = process.argv[2] ?? "";
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Shot {
  name: string;
  hash: string;
  ready: string;
  /** Source evaluated after the screen is ready, before the picture. */
  prepare?: string;
  fullPage?: boolean;
}

const shots: Shot[] = [{ name: "floor", hash: "#/", ready: ".hero-disc", fullPage: true }];
for (const r of RECORDS) {
  const rec = `#/record/${encodeURIComponent(r.id)}`;
  shots.push({ name: `record-${r.slug}`, hash: rec, ready: ".tt-title", fullPage: true });
  shots.push({ name: `seance-${r.slug}`, hash: `${rec}/seance`, ready: ".pad", fullPage: true });
  shots.push({ name: `export-${r.slug}`, hash: `${rec}/export`, ready: ".ex-title" });
}

// ── song-builder run (task 18.2) ──────────────────────────────────────────────
// For each Viewport_Size on the record columbia-14093-d-down-home-blues: the Scene_Strip with the Synths
// panel and the Melodic_Roll, the Dance_Card with two sections, and the Bounce dialog (the US confirm).
// Output: .kiro/specs/song-builder/checks/song-builder-<shot>-<w>x<h>.png plus song-builder-summary.json
// and song-builder-summary.md. Nothing in the shop-redesign folder is created or written in this mode.

const SB_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "song-builder", "checks");
const SB_RECORD = "columbia-14093-d-down-home-blues";
const CONTROLS = 'button, input:not([type="file"]), select, textarea, [role="tab"], [role="checkbox"], a[href]';
const MIN_CONTROL = 44;

interface Measure {
  scrollWidth: number;
  clientWidth: number;
  controls: number;
  smallest: { width: number; height: number; name: string } | null;
  panels: Record<string, boolean>;
}
interface SbResult extends Measure {
  shot: string;
  viewport: string;
  file: string;
  noOverflow: boolean;
  controlsBigEnough: boolean;
  panelsVisible: boolean;
  pass: boolean;
}

/** Page-side measurement, passed as source so this file needs no DOM typings. */
function measureSource(root: string, panels: readonly string[]): string {
  return `(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      return typeof el.checkVisibility === "function" ? el.checkVisibility() : true;
    };
    // Only the song-builder panels are measured (root is kept for the call shape); the rest of the page belongs to earlier specs.
    const els = [];
    for (const sel of ${JSON.stringify(panels)}) {
      for (const scope of document.querySelectorAll(sel)) {
        for (const el of scope.querySelectorAll(${JSON.stringify(CONTROLS)})) if (visible(el) && !els.includes(el)) els.push(el);
      }
    }
    void ${JSON.stringify(root)};
    let smallest = null;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const size = Math.min(r.width, r.height);
      if (smallest === null || size < Math.min(smallest.width, smallest.height)) {
        const name = (el.getAttribute("aria-label") || el.textContent || el.id || el.tagName).trim().slice(0, 40);
        smallest = { width: Math.round(r.width), height: Math.round(r.height), name };
      }
    }
    const panels = {};
    for (const sel of ${JSON.stringify(panels)}) {
      const el = document.querySelector(sel);
      panels[sel] = el !== null && visible(el);
    }
    const de = document.documentElement;
    return { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, controls: els.length, smallest, panels };
  })()`;
}

async function songBuilderRun(): Promise<void> {
  mkdirSync(SB_DIR, { recursive: true });
  const results: SbResult[] = [];
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    for (const size of SIZES) {
      const viewport = `${size.width}x${size.height}`;
      const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
      // Same routing as the shop-redesign shots: only the Dev_Server origin is reachable.
      await context.route("**/*", (route) => (route.request().url().startsWith(ORIGIN) ? route.continue() : route.abort()));
      const page = await context.newPage();
      await page.goto("about:blank");
      await page.goto(`${ORIGIN}/#/record/${encodeURIComponent(SB_RECORD)}/seance`, { waitUntil: "load", timeout: 30_000 });
      try {
        await page.waitForSelector(".pad", { timeout: 20_000 });
      } catch {
        console.log(`MISS  seance@${viewport}: .pad not found`);
      }
      await sleep(2500);

      // Open a desk tab when the tab list is showing (phone and narrow widths); wide screens show every card.
      const openTab = async (id: string): Promise<void> => {
        const tab = page.locator(`#st-tab-${id}`);
        if (await tab.isVisible()) {
          await tab.click();
          await sleep(400);
        }
      };
      const record = async (shot: string, root: string, panels: readonly string[], fullPage: boolean): Promise<void> => {
        const file = join(SB_DIR, `song-builder-${shot}-${viewport}.png`);
        await page.screenshot({ path: file, fullPage });
        const m = (await page.evaluate(measureSource(root, panels))) as Measure;
        const noOverflow = m.scrollWidth <= m.clientWidth;
        const controlsBigEnough = m.smallest === null || (m.smallest.width >= MIN_CONTROL && m.smallest.height >= MIN_CONTROL);
        const panelsVisible = panels.every((p) => m.panels[p] === true);
        const pass = noOverflow && controlsBigEnough && panelsVisible;
        results.push({ shot, viewport, file: `song-builder-${shot}-${viewport}.png`, ...m, noOverflow, controlsBigEnough, panelsVisible, pass });
        console.log(`${pass ? "PASS" : "FAIL"}  ${shot}@${viewport}  ${file}`);
      };

      // 1. Synths: add a part with a Factory_Preset so the Melodic_Roll shows.
      await openTab("synths");
      await page.getByRole("button", { name: "Add part" }).first().click();
      await sleep(600);
      const patch = page.locator(".sp-part select.sp-input").first();
      if ((await patch.count()) > 0) {
        const options = await patch.evaluate((el) => {
          const select = el as unknown as { options: ArrayLike<{ value: string; textContent: string | null }> };
          return Array.from(select.options).map((e) => ({ value: e.value, text: e.textContent ?? "" }));
        });
        const factory = options.find((o) => o.text.includes("(factory)"));
        if (factory !== undefined) await patch.selectOption(factory.value);
      }
      await sleep(600);
      await record("synths", "body", [".ss", ".sp", ".mr"], true);

      // 2. Dance card with two sections.
      await openTab("dance");
      const addSection = page.getByRole("button", { name: "Add section" }).first();
      await addSection.click();
      await addSection.click();
      await sleep(600);
      await record("dance", "body", [".dc", ".dc-row"], true);

      // 3. Bounce dialog: the US confirm comes first.
      await page.getByRole("button", { name: "Bounce song" }).first().click();
      try {
        await page.waitForSelector("dialog.confirm-us[open]", { timeout: 10_000 });
      } catch {
        console.log(`MISS  bounce@${viewport}: dialog.confirm-us not open`);
      }
      await sleep(600);
      await record("bounce", "dialog.confirm-us", ["dialog.confirm-us[open]"], false);
      await context.close();
    }
  } finally {
    await browser.close();
  }

  const allPass = results.length > 0 && results.every((r) => r.pass);
  writeFileSync(join(SB_DIR, "song-builder-summary.json"), `${JSON.stringify({ record: SB_RECORD, minControl: MIN_CONTROL, pass: allPass, results }, null, 2)}\n`);
  const rows = results.map((r) => {
    const small = r.smallest === null ? "none" : `${r.smallest.width}x${r.smallest.height} (${r.smallest.name})`;
    const panels = Object.entries(r.panels).map(([k, v]) => `${k}:${v ? "yes" : "no"}`).join(" ");
    return `| ${r.shot} | ${r.viewport} | ${r.scrollWidth} / ${r.clientWidth} | ${small} | ${panels} | ${r.pass ? "pass" : "FAIL"} |`;
  });
  writeFileSync(
    join(SB_DIR, "song-builder-summary.md"),
    [
      "# Song builder look checks",
      "",
      `Record: ${SB_RECORD}. Pass means: no horizontal page overflow (scrollWidth <= clientWidth), every visible control at least ${MIN_CONTROL} x ${MIN_CONTROL} px, and the named panels visible.`,
      "",
      "| Shot | Viewport | scrollWidth / clientWidth | Smallest control | Panels visible | Result |",
      "| --- | --- | --- | --- | --- | --- |",
      ...rows,
      "",
      `Overall: ${allPass ? "pass" : "FAIL"}`,
      "",
    ].join("\n"),
  );
  console.log(allPass ? "ALL PASS" : "SOME FAIL");
  if (!allPass) process.exitCode = 1;
}

if (process.argv.includes("--only")) {
  const which = process.argv[process.argv.indexOf("--only") + 1];
  if (which !== "song-builder") {
    console.error('Unknown --only value. Supported: --only song-builder');
    process.exit(2);
  }
  await songBuilderRun();
  process.exit(process.exitCode ?? 0);
}

mkdirSync(OUT_DIR, { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (const size of SIZES) {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
    await context.route("**/*", (route) => (route.request().url().startsWith(ORIGIN) ? route.continue() : route.abort()));
    const page = await context.newPage();
    for (const shot of shots) {
      if (only !== "" && !shot.name.startsWith(only)) continue;
      await page.goto("about:blank");
      await page.goto(`${ORIGIN}/${shot.hash}`, { waitUntil: "load", timeout: 30_000 });
      try {
        await page.waitForSelector(shot.ready, { timeout: 20_000 });
      } catch {
        console.log(`MISS  ${shot.name}@${size.width}x${size.height}: ${shot.ready} not found`);
      }
      // Let fonts, waveforms and the featured record's detail settle.
      await sleep(2500);
      if (shot.prepare !== undefined) await page.evaluate(shot.prepare);
      const file = join(OUT_DIR, `look-v2-${shot.name}-${size.width}x${size.height}.png`);
      await page.screenshot({ path: file, fullPage: shot.fullPage === true });
      console.log(`OK    ${file}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
}
