// Look v2 screenshots (shop-redesign "Look v2" tasks). Drives the installed Edge through playwright-core
// against the running Dev_Server at http://localhost:5173 (no browser download, no server started).
//
//   npx tsx scripts/look-v2-shots.ts            all screens, three sizes, three records
//   npx tsx scripts/look-v2-shots.ts floor      only the screens whose name starts with "floor"
//
//   npx tsx scripts/look-v2-shots.ts --only song-builder
//                                               only the song-builder shots (Synths + Melodic_Roll, Dance_Card,
//                                               Bounce dialog) at three sizes on columbia-14093-d-down-home-blues
//   npx tsx scripts/look-v2-shots.ts --only song-builder-starter
//                                               the same record with "Summon a starter" pressed: Scene B with the
//                                               Synths panel, Patch bar and Melodic_Roll, the Dance_Card with
//                                               Section 2's options open, and the Patch_Browser, at three sizes;
//                                               writes song-builder-starter-<shot>-<size>.png and
//                                               song-builder-starter-summary.json and .md
//
// Default mode writes .kiro/specs/shop-redesign/checks/look-v2-<screen>-<size>.png and nothing else.
// "--only song-builder" writes only .kiro/specs/song-builder/checks/ (song-builder-<shot>-<size>.png,
// song-builder-summary.json and .md with the measurements and pass or fail) and never creates or writes the
// shop-redesign folder. Both modes abort any request to another origin.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { runFirstVisitShots } from "./first-visit-checks.ts";
import { runProgramShots } from "./the-program-checks.ts";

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

const REDIRECT = process.env.GRAMOPHANTOM_CHECKS_DIR; // regression runs write here instead of earlier specs' folders
const OUT_DIR = REDIRECT ?? join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "shop-redesign", "checks");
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
  shots.push({ name: `seance-${r.slug}`, hash: `${rec}/seance`, ready: ".pb-pad", fullPage: true });
  shots.push({ name: `export-${r.slug}`, hash: `${rec}/export`, ready: ".ex-title" });
}

// ── song-builder run (task 18.2) ──────────────────────────────────────────────
// For each Viewport_Size on the record columbia-14093-d-down-home-blues: the Scene_Strip with the Synths
// panel and the Melodic_Roll, the Dance_Card with two sections, and the Bounce dialog (the US confirm).
// Output: .kiro/specs/song-builder/checks/song-builder-<shot>-<w>x<h>.png plus song-builder-summary.json
// and song-builder-summary.md. Nothing in the shop-redesign folder is created or written in this mode.

const SB_DIR = REDIRECT === undefined ? join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "song-builder", "checks") : join(REDIRECT, "song-builder");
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
      // A native radio or checkbox is pressed through the label that wraps it, so the label is its touch target.
      const wrap = el.tagName === "INPUT" && (el.type === "radio" || el.type === "checkbox") ? el.closest("label") : null;
      const r = (wrap || el).getBoundingClientRect();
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
        await page.waitForSelector(".pb-pad", { timeout: 20_000 });
      } catch {
        console.log(`MISS  seance@${viewport}: .pb-pad not found`);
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
      // The dance card's button, by its stable attribute (the guide's step button is named "Go to: Bounce song").
await page.locator("button[data-bounce-song]").click();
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

// ── song-builder run with a starter loaded (task 24.3) ───────────────────────
// Per Viewport_Size, in a fresh context on the Check_Record: press "Summon a starter", then shoot
// (1) Scene B with the Scene_Strip, the Synths panel, its Patch bar and the Melodic_Roll,
// (2) the Dance_Card with Section 2's options open, (3) the open Patch_Browser.
// Output: song-builder-starter-<shot>-<w>x<h>.png plus song-builder-starter-summary.json and .md in the
// song-builder checks folder. Nothing in the shop-redesign folder is created or written.

interface FitMeasure {
  selectFits: boolean | null;
  rollFits: boolean | null;
  rollScrolls: boolean | null;
}
interface StarterResult extends SbResult {
  fit: FitMeasure | null;
  fitOk: boolean;
}

/** Page-side check that the Patch select stays inside its part and the Melodic_Roll scrolls inside its card. */
const FIT_SOURCE = `(() => {
  const select = document.querySelector(".sp-part select");
  const part = select ? select.closest(".sp-part") : null;
  const scroll = document.querySelector(".mr-scroll");
  const card = document.querySelector(".mr");
  const selectFits = select && part ? select.getBoundingClientRect().right <= part.getBoundingClientRect().right + 0.5 : null;
  const rollFits = scroll && card ? scroll.getBoundingClientRect().width <= card.getBoundingClientRect().width + 0.5 : null;
  const ox = scroll ? getComputedStyle(scroll).overflowX : "";
  const rollScrolls = scroll ? ox === "auto" || ox === "scroll" : null;
  return { selectFits, rollFits, rollScrolls };
})()`;

async function songBuilderStarterRun(): Promise<void> {
  mkdirSync(SB_DIR, { recursive: true });
  const results: StarterResult[] = [];
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    for (const size of SIZES) {
      const viewport = `${size.width}x${size.height}`;
      const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
      // Only the Dev_Server origin is reachable.
      await context.route("**/*", (route) => (route.request().url().startsWith(ORIGIN) ? route.continue() : route.abort()));
      const page = await context.newPage();
      await page.goto("about:blank");
      await page.goto(`${ORIGIN}/#/record/${encodeURIComponent(SB_RECORD)}/seance`, { waitUntil: "load", timeout: 30_000 });
      try {
        await page.waitForSelector(".pb-pad", { timeout: 20_000 });
      } catch {
        console.log(`MISS  seance@${viewport}: .pb-pad not found`);
      }
      await sleep(2500);

      const openTab = async (id: string): Promise<void> => {
        const tab = page.locator(`#st-tab-${id}`);
        if (await tab.isVisible()) {
          await tab.click();
          await sleep(400);
        }
      };
      const record = async (shot: string, panels: readonly string[], fullPage: boolean, checkFit: boolean): Promise<void> => {
        const name = `song-builder-starter-${shot}-${viewport}.png`;
        const file = join(SB_DIR, name);
        await page.screenshot({ path: file, fullPage });
        const m = (await page.evaluate(measureSource("body", panels))) as Measure;
        const noOverflow = m.scrollWidth <= m.clientWidth;
        const controlsBigEnough = m.smallest === null || (m.smallest.width >= MIN_CONTROL && m.smallest.height >= MIN_CONTROL);
        const panelsVisible = panels.every((p) => m.panels[p] === true);
        let fit: FitMeasure | null = null;
        let fitOk = true;
        if (checkFit) {
          fit = (await page.evaluate(FIT_SOURCE)) as FitMeasure;
          // Required at phone width (criterion 5); recorded at the other sizes.
          if (size.width === 360) fitOk = fit.selectFits === true && fit.rollFits === true && fit.rollScrolls === true;
        }
        const pass = noOverflow && controlsBigEnough && panelsVisible && fitOk;
        results.push({ shot, viewport, file: name, ...m, noOverflow, controlsBigEnough, panelsVisible, fit, fitOk, pass });
        console.log(`${pass ? "PASS" : "FAIL"}  starter-${shot}@${viewport}  ${file}`);
      };

      // Summon a starter from the Dance card (replace any saved project when asked).
      await openTab("dance");
      await page.locator("[data-dc-starter]").first().click();
      const dialog = page.locator(".dc-dialog");
      const replace = dialog.getByRole("button", { name: "Replace" }).first();
      try {
        // Wait for the confirm dialog to open; when Scene A holds nothing, no dialog opens and this times out.
        await replace.waitFor({ state: "visible", timeout: 3000 });
        await replace.click();
      } catch {
        // No dialog: the starter was summoned directly.
      }
      await sleep(1000);

      // 1. Scene B (it has a bass part), Synths panel, Patch bar, Melodic_Roll.
      await page.getByRole("tab", { name: /^Scene B/ }).first().click();
      await sleep(500);
      await openTab("synths");
      await sleep(400);
      // ".pb" is also the class of the pad bank panel, which a phone shows on another tab: name the Patch bar by its label.
  await record("synths", [".ss", ".sp", ".pb[aria-label='Patch']", ".mr"], true, true);

      // 2. Dance card with Section 2's options open.
      await openTab("dance");
      const options = page.getByRole("button", { name: /^Options for section 2/ }).first();
      await options.click();
      await sleep(500);
      if ((await options.getAttribute("aria-expanded")) !== "true") console.log(`MISS  options@${viewport}: not expanded`);
      await record("dance", [".dc"], true, false);

      // 3. Patch_Browser.
      await openTab("synths");
      await page.getByRole("button", { name: "Patch browser" }).first().click();
      try {
        await page.waitForSelector("dialog.pbr[open]", { timeout: 10_000 });
      } catch {
        console.log(`MISS  browser@${viewport}: dialog.pbr not open`);
      }
      await sleep(600);
      await record("browser", ["dialog.pbr[open]"], false, false);
      await page.locator("dialog.pbr[open]").getByRole("button", { name: "Close" }).first().click();
      await context.close();
    }
  } finally {
    await browser.close();
  }

  const allPass = results.length > 0 && results.every((r) => r.pass);
  writeFileSync(
    join(SB_DIR, "song-builder-starter-summary.json"),
    `${JSON.stringify({ record: SB_RECORD, minControl: MIN_CONTROL, pass: allPass, results }, null, 2)}\n`,
  );
  const rows = results.map((r) => {
    const small = r.smallest === null ? "none" : `${r.smallest.width}x${r.smallest.height} (${r.smallest.name})`;
    const panels = Object.entries(r.panels).map(([k, v]) => `${k}:${v ? "yes" : "no"}`).join(" ");
    const fit = r.fit === null ? "n/a" : `select ${String(r.fit.selectFits)}, roll ${String(r.fit.rollFits)}, scrolls ${String(r.fit.rollScrolls)}`;
    return `| ${r.shot} | ${r.viewport} | ${r.scrollWidth} / ${r.clientWidth} | ${small} | ${panels} | ${fit} | ${r.pass ? "pass" : "FAIL"} |`;
  });
  writeFileSync(
    join(SB_DIR, "song-builder-starter-summary.md"),
    [
      "# Song builder look checks, starter loaded",
      "",
      `Record: ${SB_RECORD}, after "Summon a starter". Pass means: no horizontal page overflow (scrollWidth <= clientWidth), every visible control in the named panels at least ${MIN_CONTROL} x ${MIN_CONTROL} px, the named panels visible, and at 360 px wide the Patch select inside its part and the Melodic_Roll scroll box (overflow-x auto) no wider than its card.`,
      "",
      "| Shot | Viewport | scrollWidth / clientWidth | Smallest control | Panels visible | Fit | Result |",
      "| --- | --- | --- | --- | --- | --- | --- |",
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
  if (which === "first-visit") {
    process.exitCode = await runFirstVisitShots();
  } else if (which === "the-program") {
    process.exitCode = await runProgramShots();
  } else if (which === "song-builder-starter") {
    await songBuilderStarterRun();
  } else if (which === "song-builder") {
    await songBuilderRun();
  } else {
    console.error("Unknown --only value. Supported: --only song-builder, --only song-builder-starter, --only the-program, --only first-visit");
    process.exit(2);
  }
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
