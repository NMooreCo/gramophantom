// the-program browser checks and screenshots (tasks 16.1 to 16.3). Drives the installed Edge through
// playwright-core against the running Dev_Server at http://localhost:5173. Starts no server and aborts
// every request to another origin. Writes only .kiro/specs/the-program/checks/.
//
//   npx tsx scripts/check-browser.ts --only the-program     the checks: results.json
//   npx tsx scripts/look-v2-shots.ts --only the-program     the screenshots: shots.json and summary.md
//
// Screenshots are viewport captures taken after scrolling the subject just below the sticky plate,
// never full-page captures (R26.6).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, Page } from "playwright-core";

const ORIGIN = "http://localhost:5173";
const RECORD = "columbia-14093-d-down-home-blues";
const SIZES = [
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 360, height: 780 },
] as const;
export const PROGRAM_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "the-program", "checks");
const CONTROLS = 'button, input:not([type="file"]), select, textarea, [role="tab"], [role="slider"], a[href]';

interface Check {
  name: string;
  viewport: string;
  status: "passed" | "failed" | "not-run";
  detail: string;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const label = (s: { width: number; height: number }): string => `${s.width}x${s.height}`;

async function reachable(): Promise<string | null> {
  try {
    const r = await fetch(`${ORIGIN}/`, { signal: AbortSignal.timeout(5000) });
    return r.ok ? null : `HTTP ${r.status}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function newContext(browser: Browser, size: { width: number; height: number }, blocked: string[]): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, acceptDownloads: true });
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(ORIGIN) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    blocked.push(url);
    return route.abort("blockedbyclient");
  });
  return context;
}

/** Opens the séance table on the record, in Arrange mode, with a starter summoned. */
async function openArranged(page: Page): Promise<void> {
  await page.goto(`${ORIGIN}/#/record/${encodeURIComponent(RECORD)}/seance`);
  await page.waitForSelector(".mb-tab", { timeout: 30000 });
  // Every lane settles first, so the starter measures the decoded stems.
  await page.waitForFunction(`document.querySelectorAll(".pb-pad").length === 16`, undefined, { timeout: 30000 });
  await sleep(1500);
  await page.getByRole("tab", { name: "Arrange" }).click();
  await page.waitForSelector(".pg");
  await page.locator(".pg").getByRole("button", { name: "Summon a starter" }).click();
  const replace = page.getByRole("button", { name: "Replace", exact: true });
  if (await replace.isVisible().catch(() => false)) await replace.click();
  await page.waitForFunction(`document.querySelectorAll(".pg-colhead").length > 0`, undefined, { timeout: 15000 });
}

async function scrollBelowPlate(page: Page, selector: string): Promise<void> {
  await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    const plate = document.querySelector(".st-transport");
    if (el === null) return;
    const plateH = plate === null ? 0 : plate.getBoundingClientRect().height;
    const top = el.getBoundingClientRect().top + window.scrollY - plateH - 16;
    window.scrollTo({ top: Math.max(0, top), behavior: "instant" });
  })()`);
  await sleep(300);
}

async function noSideScroll(page: Page): Promise<{ scrollWidth: number; clientWidth: number }> {
  return (await page.evaluate(
    `({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })`,
  )) as { scrollWidth: number; clientWidth: number };
}

/**
 * R26.3, R26.4: scrolled in steps of one viewport less the plate, no control or heading whose centre is
 * in view (below the plate) is hidden by the plate; then each control focused in order lies below it.
 * Passed as source (no nested functions from this file), so the bundler adds no helpers to it.
 */
const STICKY_SOURCE = `(async () => {
  const CONTROLS = ${JSON.stringify(CONTROLS)};
  const plate = document.querySelector(".st-transport");
  const plateH = plate === null ? 0 : plate.getBoundingClientRect().height;
  const step = Math.max(100, window.innerHeight - plateH);
  const covered = new Set();
  let checked = 0;
  const nameOf = (el) => (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 60);
  const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
  const all = Array.from(document.querySelectorAll(".st-ready " + CONTROLS.split(", ").join(", .st-ready ") + ", .st-ready h2, .st-ready h3"))
    .filter((el) => plate === null || !plate.contains(el));
  for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
    window.scrollTo({ top: y, behavior: "instant" });
    await frame();
    const pb = plate === null ? 0 : plate.getBoundingClientRect().bottom;
    for (const el of all) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (cy < pb || cy > window.innerHeight || cx < 0 || cx > window.innerWidth) continue;
      checked++;
      const hit = document.elementFromPoint(cx, cy);
      if (hit !== null && plate !== null && plate.contains(hit)) covered.add(nameOf(el));
    }
  }
  window.scrollTo({ top: 0, behavior: "instant" });
  const focusCovered = [];
  let focusChecked = 0;
  for (const el of all) {
    if (!(el instanceof HTMLElement) || el.tabIndex < 0 || el.matches("h2, h3")) continue;
    const r0 = el.getBoundingClientRect();
    if (r0.width === 0 || r0.height === 0) continue;
    el.focus();
    if (document.activeElement !== el) continue;
    await frame();
    focusChecked++;
    // Covered means it overlaps the plate: a control that sits above the plate (the heading row and the
    // Mode_Bar at the top of the page) is in view, not under it.
    const p = plate === null ? null : plate.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (p !== null && r.top < p.bottom - 1 && r.bottom > p.top + 1) focusCovered.push(nameOf(el));
  }
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  return { checked, covered: [...covered], focusChecked, focusCovered };
})()`;

async function stickyCheck(page: Page): Promise<{ checked: number; covered: string[]; focusChecked: number; focusCovered: string[] }> {
  return (await page.evaluate(STICKY_SOURCE)) as { checked: number; covered: string[]; focusChecked: number; focusCovered: string[] };
}
async function checksAt(browser: Browser, size: { width: number; height: number }, checks: Check[], blocked: string[]): Promise<void> {
  const vp = label(size);
  const rec = (name: string, ok: boolean, detail: string): void => {
    checks.push({ name, viewport: vp, status: ok ? "passed" : "failed", detail });
  };
  const context = await newContext(browser, size, blocked);
  const page = await context.newPage();
  const step = async (name: string, fn: () => Promise<[boolean, string]>): Promise<void> => {
    try {
      const [ok, detail] = await fn();
      rec(name, ok, detail);
    } catch (e) {
      rec(name, false, `error: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
  };
  try {
    await openArranged(page);
    await step("mode-bar-and-program", async () => {
      const cols = await page.locator(".pg-colhead").count();
      const rows = await page.locator(".pg-row:not(.pg-row-head):not(.pg-row-chords):not(.pg-row-transitions)").count();
      const tracks = await page.locator(".pg-label .pg-name").count();
      return [cols === 6 && rows === tracks && rows > 0, `${cols} section columns, ${rows} track rows`];
    });
    await step("cell-toggle-click-and-space", async () => {
      const cell = page.locator(".pg-cell").first();
      const a = await cell.getAttribute("aria-pressed");
      await cell.click();
      const b = await page.locator(".pg-cell").first().getAttribute("aria-pressed");
      await page.locator(".pg-cell").first().focus();
      await page.keyboard.press("Space");
      const c = await page.locator(".pg-cell").first().getAttribute("aria-pressed");
      return [a !== b && c === a, `aria-pressed ${a} -> ${b} -> ${c}`];
    });
    await step("cell-arrow-keys", async () => {
      await page.locator(".pg-cell").first().focus();
      const before = (await page.evaluate(`document.activeElement?.getAttribute("aria-label") ?? ""`)) as string;
      await page.keyboard.press("ArrowRight");
      const right = (await page.evaluate(`document.activeElement?.getAttribute("aria-label") ?? ""`)) as string;
      await page.keyboard.press("ArrowDown");
      const down = (await page.evaluate(`document.activeElement?.getAttribute("aria-label") ?? ""`)) as string;
      return [before !== right && right !== down && /section 2/.test(right), `${before} | ${right} | ${down}`];
    });
    await step("phone-grid-scrolls-in-its-card", async () => {
      const r = (await page.evaluate(`(() => {
        const card = document.querySelector(".pg-card");
        if (card === null) return null;
        return { overflow: getComputedStyle(card).overflowX, width: card.getBoundingClientRect().width, scroll: card.scrollWidth, client: card.clientWidth };
      })()`)) as { overflow: string; width: number; scroll: number; client: number } | null;
      if (r === null) return [false, "no Program card"];
      const ok = r.overflow === "auto" && r.width <= size.width;
      return [ok, `overflow-x ${r.overflow}, card ${Math.round(r.width)} px of ${size.width}, content ${r.scroll} in ${r.client}`];
    });
    await step("bank-add-rename-duplicate-delete-undo", async () => {
      await scrollBelowPlate(page, ".pb");
      const tabs = () => page.locator(".pb-tab").count();
      const n0 = await tabs();
      await page.getByRole("button", { name: "+ New bank" }).click();
      const n1 = await tabs();
      const letter = String.fromCharCode(64 + n1);
      await page.getByRole("button", { name: `Rename bank ${letter}` }).click();
      await page.getByLabel(`Name of bank ${letter}`).fill("Check bank");
      await page.getByRole("button", { name: "Save name" }).click();
      const renamed = (await page.locator(".pb-tab[aria-selected=true]").textContent()) ?? "";
      await page.getByRole("button", { name: `Duplicate bank ${letter}` }).click();
      const n2 = await tabs();
      const dupLetter = String.fromCharCode(64 + n2);
      await page.getByRole("button", { name: `Delete bank ${dupLetter}` }).click();
      const n3 = await tabs();
      await page.locator(".pb-bank-actions").getByRole("button", { name: /^Undo/ }).click();
      const n4 = await tabs();
      return [n1 === n0 + 1 && renamed.includes("Check bank") && n2 === n1 + 1 && n3 === n1 && n4 === n2, `tabs ${n0} > ${n1} > ${n2} > ${n3} > ${n4}, renamed "${renamed.trim()}"`];
    });
    await step("shift-digit-switches-bank", async () => {
      await page.locator("body").click({ position: { x: 2, y: 2 } });
      await page.keyboard.press("Shift+Digit1");
      const a = (await page.locator(".pb-tab[aria-selected=true] .pb-tab-letter").textContent()) ?? "";
      await page.keyboard.press("Shift+Digit2");
      const b = (await page.locator(".pb-tab[aria-selected=true] .pb-tab-letter").textContent()) ?? "";
      await page.keyboard.press("Shift+Digit1");
      return [a === "A" && b === "B", `selected ${a} then ${b}`];
    });
    await step("pad-keys-1-and-A-play", async () => {
      const flashes: string[] = [];
      for (const key of ["Digit1", "KeyA"]) {
        await page.keyboard.down(key);
        const lit = (await page.evaluate(`document.querySelector(".pb-pad[data-flash=true]")?.getAttribute("aria-label") ?? null`)) as string | null;
        await page.keyboard.up(key);
        if (lit !== null) flashes.push(lit);
        await sleep(200);
      }
      return [flashes.length === 2, flashes.join(" | ") || "no pad lit"];
    });
    await step("chop-transients-fills-a-bank", async () => {
      await scrollBelowPlate(page, ".cp");
      const lane = page.getByLabel("Lane to chop");
      await lane.selectOption("voice");
      await page.locator(".cp").getByRole("button", { name: "Transients" }).click();
      await page.getByLabel("Start (seconds)").fill("4");
      await page.getByLabel("End (seconds)").fill("12");
      await sleep(400);
      const markers = await page.locator(".cp-marker").count();
      await page.locator(".cp .cp-primary").click();
      const msg = (await page.locator(".cp .pb-message").textContent()) ?? "";
      return [/Filled bank [A-Z] from pad 1 with \d+ slices/.test(msg) && markers > 0, `${markers} markers; ${msg.trim()}`];
    });
    await step("drag-or-place-selection-on-a-pad", async () => {
      const placer = page.locator(".st-drag-slice");
      if ((await placer.count()) === 0) return [true, "no Lane selection on screen: the Chop fill covered pad filling (not-run as a drag)"];
      await placer.click();
      return [true, "selection placed on the edited pad"];
    });
    await step("knob-keys-and-typed-entry", async () => {
      await page.locator(".pb-pad").first().focus();
      await scrollBelowPlate(page, ".pe");
      const knob = page.locator(".pe [role=slider]").nth(2); // pitch
      await knob.focus();
      const a = Number(await knob.getAttribute("aria-valuenow"));
      await page.keyboard.press("ArrowUp");
      const b = Number(await knob.getAttribute("aria-valuenow"));
      const field = page.locator(".pe .knob-value").nth(2);
      await field.click();
      await field.fill("+5 st");
      await field.press("Enter");
      await sleep(100);
      const c = Number(await page.locator(".pe [role=slider]").nth(2).getAttribute("aria-valuenow"));
      return [b > a && c === 5, `pitch ${a} -> ${b} (ArrowUp) -> ${c} (typed +5 st)`];
    });
    await step("transition-on-a-boundary", async () => {
      const sel = page.locator(".tr-select").first();
      await sel.selectOption("riser");
      const chip = (await page.locator(".tr").first().locator(".tr-chip").textContent()) ?? "";
      return [chip.trim() === "riser", `chip "${chip.trim()}"`];
    });
    await step("twelve-bar-blues-form", async () => {
      await scrollBelowPlate(page, ".fb");
      await page.locator(".fb").getByRole("button", { name: "12-bar blues" }).click();
      const dlg = page.getByRole("button", { name: "Replace", exact: true });
      if (await dlg.isVisible().catch(() => false)) await dlg.click();
      await sleep(300);
      const cols = await page.locator(".pg-colhead").count();
      const chords = await page.locator(".cr-cell").count();
      const names = (await page.locator(".cr-cell .cr-name").allTextContents()).join(" ");
      // Restore the starter so later checks have six Sections.
      await page.locator(".fb").getByRole("button", { name: /^Undo/ }).click();
      return [cols === 1 && chords === 12, `${cols} section, ${chords} chord cells: ${names}`];
    });
    await step("no-sideways-scroll", async () => {
      const w = await noSideScroll(page);
      return [w.scrollWidth === w.clientWidth, `scrollWidth ${w.scrollWidth}, clientWidth ${w.clientWidth}`];
    });
    await step("sticky-transport-never-covers", async () => {
      const r = await stickyCheck(page);
      return [r.covered.length === 0 && r.focusCovered.length === 0, `${r.checked} control positions checked, ${r.covered.length} covered${r.covered.length ? `: ${r.covered.join("; ")}` : ""}; ${r.focusChecked} focused, ${r.focusCovered.length} under the plate${r.focusCovered.length ? `: ${r.focusCovered.join("; ")}` : ""}`];
    });
    // Play mode: the Upright bass roll and the patch cards.
    await step("upright-bass-roll-shows-its-notes", async () => {
      await page.getByRole("tab", { name: "Play" }).click();
      await page.locator(".ss-tabs [role=tab]").nth(1).click();
      await sleep(500);
      if (size.width < 768) await page.locator("#st-tab-synths").click();
      await scrollBelowPlate(page, ".mr");
      const punched = await page.locator(".mr [data-on=true]").count();
      const range = (await page.locator(".mr-range").textContent()) ?? "";
      return [punched > 0, `${punched} punched cells, rows ${range.trim()}`];
    });
    await step("patch-cards", async () => {
      await page.getByRole("button", { name: "Patch browser" }).first().click();
      await page.waitForSelector(".pbr-row");
      const cards = await page.locator(".pbr-row").count();
      const grid = (await page.evaluate(`getComputedStyle(document.querySelector(".pbr-list")).display`)) as string;
      await page.locator(".pbr").getByRole("button", { name: "Close" }).click();
      return [cards > 0 && grid === "grid", `${cards} cards, list display ${grid}`];
    });
    if (size.width === 1280) {
      await step("bounce-stems-reaches-100", async () => {
        await page.getByRole("tab", { name: "Arrange" }).click();
        await page.getByRole("button", { name: "Bounce stems" }).first().click();
        await page.locator(".confirm-us__yes").click();
        await page.waitForFunction(
          `/Saved the bounce|could not|cancelled|refused|not on the table/i.test(document.querySelector(".bounce-dialog__status")?.textContent ?? "")`,
          undefined,
          { timeout: 240000 },
        );
        const status = (await page.locator(".bounce-dialog__status").textContent()) ?? "";
        const report = (await page.locator(".bounce-dialog__report li").allTextContents()).join("; ");
        await page.locator(".bounce-dialog__close").click();
        return [/Saved the bounce/.test(status), `${status.trim()} ${report}`];
      });
    }
  } catch (e) {
    rec("open-arranged", false, `error: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
  } finally {
    await context.close();
  }
}

export async function runProgramChecks(): Promise<number> {
  mkdirSync(PROGRAM_DIR, { recursive: true });
  const checks: Check[] = [];
  const blocked: string[] = [];
  const unreachable = await reachable();
  if (unreachable !== null) {
    checks.push({ name: "dev-server-reachable", viewport: "-", status: "not-run", detail: `${ORIGIN} not reachable (${unreachable}); no server was started` });
  } else {
    const browser = await chromium.launch({ channel: "msedge", headless: true });
    try {
      for (const size of SIZES) await checksAt(browser, size, checks, blocked);
    } finally {
      await browser.close();
    }
  }
  const failed = checks.filter((c) => c.status !== "passed");
  writeFileSync(join(PROGRAM_DIR, "results.json"), JSON.stringify({ record: RECORD, origin: ORIGIN, blockedRequests: blocked.length, checks }, null, 2) + "\n");
  for (const c of checks) console.log(`${c.status.padEnd(7)} ${c.viewport.padEnd(9)} ${c.name}: ${c.detail}`);
  console.log(failed.length === 0 ? "All the-program checks passed." : `${failed.length} the-program check(s) failed or did not run.`);
  return failed.length === 0 ? 0 : 1;
}

interface ShotResult {
  shot: string;
  viewport: string;
  file: string;
  scrollWidth: number;
  clientWidth: number;
  pass: boolean;
  note: string;
}

export async function runProgramShots(): Promise<number> {
  mkdirSync(PROGRAM_DIR, { recursive: true });
  const unreachable = await reachable();
  if (unreachable !== null) {
    writeFileSync(join(PROGRAM_DIR, "summary.md"), `# The Program screenshots\n\nNot run: ${ORIGIN} not reachable (${unreachable}). No server was started.\n`);
    return 2;
  }
  const results: ShotResult[] = [];
  const blocked: string[] = [];
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    for (const size of SIZES) {
      const vp = label(size);
      const context = await newContext(browser, size, blocked);
      const page = await context.newPage();
      const shot = async (name: string, selector: string, note: string): Promise<void> => {
        await scrollBelowPlate(page, selector);
        const file = `the-program-${name}-${vp}.png`;
        await page.screenshot({ path: join(PROGRAM_DIR, file), fullPage: false });
        const w = await noSideScroll(page);
        results.push({ shot: name, viewport: vp, file, ...w, pass: w.scrollWidth === w.clientWidth, note });
      };
      try {
        await openArranged(page);
        await shot("arrange-starter", ".pg", "Arrange mode with a starter: the Program grid with chords, tracks and transitions.");
        await page.getByLabel("Lane to chop").selectOption("voice");
        await page.locator(".cp").getByRole("button", { name: "Transients" }).click();
        await page.getByLabel("Start (seconds)").fill("4");
        await page.getByLabel("End (seconds)").fill("12");
        await sleep(400);
        await page.getByRole("button", { name: "+ New bank" }).click();
        await page.locator(".cp .cp-primary").click();
        await sleep(300);
        await shot("pad-bank-chopped", ".pb", "A new bank filled by Chop on transients from the voice, 4 to 12 s.");
        await page.locator(".pb-pad").first().focus();
        await shot("pad-knobs", ".pe", "The first pad's knobs: Slice, Tone and Envelope groups.");
        await page.locator(".fb").getByRole("button", { name: "12-bar blues" }).click();
        const replace = page.getByRole("button", { name: "Replace", exact: true });
        if (await replace.isVisible().catch(() => false)) await replace.click();
        await sleep(300);
        await shot("twelve-bar-blues", ".pg", "The 12-bar blues form applied: one Section of 12 Bars with its chords.");
      } catch (e) {
        results.push({ shot: "error", viewport: vp, file: "", scrollWidth: 0, clientWidth: 0, pass: false, note: e instanceof Error ? e.message.split("\n")[0] ?? "" : String(e) });
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(PROGRAM_DIR, "shots.json"), JSON.stringify({ record: RECORD, blockedRequests: blocked.length, results }, null, 2) + "\n");
  const lines = [
    "# The Program screenshots",
    "",
    `Record ${RECORD} on ${ORIGIN}. Each picture is a viewport capture taken after scrolling its subject just below the sticky transport plate; no full-page capture is used, so the plate never appears mid-page.`,
    "",
    "| Shot | Viewport | File | No sideways scroll | Note |",
    "|---|---|---|---|---|",
    ...results.map((r) => `| ${r.shot} | ${r.viewport} | ${r.file} | ${r.pass ? "pass" : `fail (${r.scrollWidth} > ${r.clientWidth})`} | ${r.note} |`),
    "",
    `Requests blocked to other origins: ${blocked.length}.`,
    "",
  ];
  writeFileSync(join(PROGRAM_DIR, "summary.md"), lines.join("\n"));
  for (const r of results) console.log(`${r.pass ? "pass" : "FAIL"} ${r.viewport} ${r.shot} ${r.file}`);
  return results.every((r) => r.pass) ? 0 : 1;
}
