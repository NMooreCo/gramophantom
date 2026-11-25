// first-visit browser checks and screenshots. Drives the installed Edge through playwright-core against the
// running Dev_Server at http://localhost:5173. Starts no server, aborts every request to another origin, runs
// no deploy and nothing with --remote. Writes only .kiro/specs/first-visit/checks/.
//
//   npx tsx scripts/check-browser.ts --only first-visit     the checks and the screenshots
//   npx tsx scripts/look-v2-shots.ts --only first-visit     the same run (the shots come from the checks)
//
// Screenshots are viewport captures, never full-page ones. Pointer input goes through page.mouse only.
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
type Size = { width: number; height: number };
// GRAMOPHANTOM_CHECKS_DIR sends the run to another spec's checks folder (song-form-polish re-runs these checks).
export const FIRST_VISIT_DIR =
  process.env.GRAMOPHANTOM_CHECKS_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "first-visit", "checks");

interface Check {
  name: string;
  viewport: string;
  status: "passed" | "failed" | "not-run";
  detail: string;
}
const checks: Check[] = [];
const shots: string[] = [];
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const label = (s: Size): string => `${s.width}x${s.height}`;
const note = (name: string, viewport: string, ok: boolean, detail: string): void => {
  checks.push({ name, viewport, status: ok ? "passed" : "failed", detail });
  console.log(`${ok ? "pass" : "FAIL"}  ${name} [${viewport}] ${detail}`);
};
const notRun = (name: string, viewport: string, detail: string): void => {
  checks.push({ name, viewport, status: "not-run", detail });
  console.log(`skip  ${name} [${viewport}] ${detail}`);
};

async function reachable(): Promise<string | null> {
  try {
    const r = await fetch(`${ORIGIN}/`, { signal: AbortSignal.timeout(5000) });
    return r.ok ? null : `HTTP ${r.status}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function newContext(browser: Browser, size: Size, blocked: string[], blockStorage = false): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, acceptDownloads: true });
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(ORIGIN) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    blocked.push(url);
    return route.abort("blockedbyclient");
  });
  if (blockStorage) {
    await context.addInitScript(`Object.defineProperty(window, "localStorage", { get() { throw new DOMException("blocked", "SecurityError"); } });`);
  }
  return context;
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(FIRST_VISIT_DIR, name) });
  shots.push(name);
}

async function scrollBelowPlate(page: Page, selector: string): Promise<void> {
  await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    const plate = document.querySelector(".st-transport");
    if (el === null) return;
    const plateH = plate === null ? 0 : plate.getBoundingClientRect().height;
    window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - plateH - 16), behavior: "instant" });
  })()`);
  await sleep(300);
}

const sideScroll = async (page: Page): Promise<{ scrollWidth: number; clientWidth: number }> =>
  (await page.evaluate(`({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })`)) as {
    scrollWidth: number;
    clientWidth: number;
  };

async function openTable(page: Page): Promise<void> {
  await page.goto(`${ORIGIN}/#/record/${encodeURIComponent(RECORD)}/seance`);
  await page.waitForSelector(".mb-tab", { timeout: 30000 });
  await page.waitForFunction(`document.querySelectorAll(".pb-pad").length === 16`, undefined, { timeout: 30000 });
  await sleep(1500); // the lanes settle
}

/** The shop floor, then Hear it built. Returns the time from the click to the song playing, in ms. */
async function hearItBuilt(page: Page): Promise<number> {
  await page.goto(`${ORIGIN}/#/`);
  const button = page.getByRole("button", { name: "Hear it built" });
  await button.waitFor({ state: "visible", timeout: 30000 });
  const t0 = Date.now();
  await button.click();
  await page.waitForSelector(".pg-actions button:has-text('Stop')", { timeout: 25000 });
  return Date.now() - t0;
}

/** Every Track label and Section header in the Program, with whether its text is cut off. */
const CLIP_SOURCE = `(() => {
  const out = [];
  const sel = ".pg-name, .pg-kind, .pg-colname, .pg-bars, .pg-scene";
  for (const el of document.querySelectorAll(".pg " + sel.split(", ").join(", .pg "))) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const clipped = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    if (clipped) out.push({ cls: el.className, text: (el.textContent || "").trim().slice(0, 40), sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight });
  }
  return out;
})()`;

async function labelChecks(page: Page, size: Size): Promise<void> {
  const clipped = (await page.evaluate(CLIP_SOURCE)) as { cls: string; text: string }[];
  note("program labels and headers are not cut off", label(size), clipped.length === 0, clipped.length === 0 ? "none clipped" : JSON.stringify(clipped));
  const names = (await page.evaluate(
    `Array.from(document.querySelectorAll(".pg-name")).map((e) => ({ text: (e.textContent || "").trim(), short: e.getAttribute("data-short"), title: e.getAttribute("title") }))`,
  )) as { text: string; short: string | null; title: string | null }[];
  const shortWithoutTitle = names.filter((n) => n.short === "true" && (n.title === null || n.title === ""));
  note("a shortened track label keeps its full name as the tooltip", label(size), shortWithoutTitle.length === 0, JSON.stringify(names));
  const heads = (await page.evaluate(
    `Array.from(document.querySelectorAll(".pg-colhead")).map((e) => ({ aria: e.getAttribute("aria-label"), lines: Array.from(e.querySelectorAll(".pg-bars, .pg-scene")).map((x) => Math.round(x.getBoundingClientRect().top)) }))`,
  )) as { aria: string | null; lines: number[] }[];
  const shortCols = heads.filter((h) => /, 2 bars,/.test(h.aria ?? ""));
  const stacked = shortCols.every((h) => h.lines.length === 2 && (h.lines[1] ?? 0) > (h.lines[0] ?? 0));
  note("a 2-bar column shows the bar count on its own line with the scene letter under it", label(size), shortCols.length > 0 && stacked, JSON.stringify(shortCols));
}

/** The Chord_Row's chord names, section by section, as the page shows them. */
async function chordNames(page: Page): Promise<string[][]> {
  return (await page.evaluate(
    `Array.from(document.querySelectorAll(".pg-row-chords .pg-col")).map((col) => Array.from(col.querySelectorAll(".cr-cell")).map((c) => (c.firstChild && c.firstChild.textContent || "").trim()))`,
  )) as string[][];
}

async function runAll(): Promise<void> {
  mkdirSync(FIRST_VISIT_DIR, { recursive: true });
  const blocked: string[] = [];
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    // ----- the shop floor with the new button -----
    {
      const size = SIZES[0];
      const ctx = await newContext(browser, size, blocked);
      const page = await ctx.newPage();
      await page.goto(`${ORIGIN}/#/`);
      const button = page.getByRole("button", { name: "Hear it built" });
      await button.waitFor({ state: "visible", timeout: 30000 });
      const box = await button.boundingBox();
      const sibling = await page.getByRole("link", { name: /Summon tonight/ }).boundingBox();
      note("Hear it built is a button in the hero next to Summon tonight's spirits", label(size), box !== null && sibling !== null && Math.abs(box.y - sibling.y) < 8, JSON.stringify({ box, sibling }));
      note("Hear it built is at least 44 x 44 px", label(size), box !== null && box.width >= 44 && box.height >= 44, JSON.stringify(box));
      await shot(page, `01-shop-floor-${label(size)}.png`);
      await ctx.close();
    }

    // ----- Hear it built, at each size -----
    for (const size of SIZES) {
      const ctx = await newContext(browser, size, blocked);
      const page = await ctx.newPage();
      const ms = await hearItBuilt(page);
      const mode = await page.locator(".mb-tab[aria-selected='true']").innerText();
      note("Hear it built opens the table in Arrange", label(size), mode.trim() === "Arrange", mode.trim());
      const confirm = await page.getByRole("button", { name: "Replace", exact: true }).isVisible().catch(() => false);
      const columns = await page.locator(".pg-colhead").count();
      note("the starter was applied with no confirmation", label(size), !confirm && columns > 0, `${columns} sections, confirmation shown: ${confirm}`);
      note("the song is playing within 20 s of the click", label(size), ms <= 20000, `${ms} ms from the click to the Stop control`);
      const before = (await page.evaluate(`(document.querySelector(".pg-playhead") || { style: {} }).style.left || ""`)) as string;
      await sleep(1200);
      const after = (await page.evaluate(`(document.querySelector(".pg-playhead") || { style: {} }).style.left || ""`)) as string;
      note("the playhead moves", label(size), before !== "" && after !== "" && before !== after, `${before} -> ${after}`);
      const side = await sideScroll(page);
      note("no sideways scroll", label(size), side.scrollWidth <= side.clientWidth, JSON.stringify(side));
      await scrollBelowPlate(page, ".pg");
      await labelChecks(page, size);
      await shot(page, `02-arrange-after-hear-it-built-${label(size)}.png`);
      if (size === SIZES[0]) {
        // The 12-bar blues starter chord row.
        const names = await chordNames(page);
        // song-form-polish R1.10: whole 12-bar cycles. Intro 2, Verse 4, Chorus 8, Break 2, then the same Verse and Chorus.
        const verse = ["Cm", "Cm", "Cm", "Cm"];
        const chorus = ["Fm", "Fm", "Cm", "Cm", "G7", "Fm", "Cm", "G7"];
        const want = [["Cm", "Cm"], verse, chorus, ["Cm", "Cm"], verse, chorus];
        note("the blues starter's chord row is two whole 12-bar cycles in the record's key, each ending on its V7", label(size), JSON.stringify(names) === JSON.stringify(want), JSON.stringify(names));        await scrollBelowPlate(page, ".pg-row-chords");
        await shot(page, `05-blues-chord-row-${label(size)}.png`);
      }
      await ctx.close();
    }

    // ----- the guide -----
    for (const size of [SIZES[0], SIZES[2]]) {
      const ctx = await newContext(browser, size, blocked);
      const page = await ctx.newPage();
      await openTable(page);
      const guide = page.getByRole("region", { name: "Séance guide" });
      note("the guide shows on a first visit", label(size), await guide.isVisible(), "region named Séance guide");
      note("the guide is a region, not a dialog", label(size), (await page.locator("[role=dialog], [aria-modal=true]").count()) === 0, "no dialog on the page");
      const h = (await guide.boundingBox())?.height ?? 0;
      note("the guide is at most half the viewport tall", label(size), h <= size.height / 2, `${Math.round(h)} px`);
      const side = await sideScroll(page);
      note("the guide adds no sideways scroll", label(size), side.scrollWidth <= side.clientWidth, JSON.stringify(side));
      await page.evaluate(`window.scrollTo({ top: 0, behavior: "instant" })`);
      await sleep(600);
      await shot(page, `03-guide-${label(size)}.png`);
      if (size === SIZES[0]) {
        // Each step moves focus to the control it names.
        const focused = async (): Promise<string> =>
          (await page.evaluate(`(() => { const a = document.activeElement; return a ? (a.getAttribute("data-dc-starter") !== null ? "summon" : a.getAttribute("data-play-song") !== null ? "play" : a.classList.contains("pg-cell") ? "light" : a.getAttribute("data-bounce-song") !== null ? "bounce" : a.tagName) : "" })()`)) as string;
        await guide.getByRole("button", { name: "Summon a starter" }).click();
        await sleep(400);
        note("the Summon a starter step focuses that button", label(size), (await focused()) === "summon", await focused());
        await page.locator(".pg").getByRole("button", { name: "Summon a starter" }).click();
        const replace = page.getByRole("button", { name: "Replace", exact: true });
        if (await replace.isVisible().catch(() => false)) await replace.click();
        await page.waitForSelector(".pg-colhead", { timeout: 15000 });
        for (const [step, key] of [["Play song", "play"], ["Light a cell in the Program", "light"], ["Bounce song", "bounce"]] as const) {
          const btn = guide.getByRole("button", { name: step });
          if ((await btn.getAttribute("aria-disabled")) === "true") {
            notRun(`the ${step} step focuses its control`, label(size), "the step says it is not available for this record");
            continue;
          }
          await btn.click();
          await sleep(400);
          note(`the ${step} step focuses its control`, label(size), (await focused()) === key, await focused());
        }
        // Got it hides it for good; the Guide button brings it back.
        await guide.getByRole("button", { name: "Got it" }).click();
        await sleep(300);
        note("Got it hides the guide", label(size), !(await guide.isVisible()), "hidden");
        const onButton = await page.evaluate(`document.activeElement && document.activeElement.textContent`);
        note("Got it moves focus to the Guide button", label(size), onButton === "Guide", String(onButton));
        await page.reload();
        await page.waitForSelector(".mb-tab", { timeout: 30000 });
        await sleep(1000);
        note("the guide stays hidden after a reload", label(size), !(await guide.isVisible()), "hidden after reload");
        const guideButton = page.getByRole("button", { name: "Guide", exact: true });
        await guideButton.click();
        await sleep(300);
        note("the Guide button brings it back", label(size), (await guide.isVisible()) && (await guideButton.getAttribute("aria-expanded")) === "true", "shown, aria-expanded true");
        await page.keyboard.press("Escape");
        await sleep(300);
        note("Escape closes the guide", label(size), !(await guide.isVisible()), "hidden");
      }
      await ctx.close();
    }

    // ----- storage blocked -----
    {
      const size = SIZES[0];
      const ctx = await newContext(browser, size, blocked, true);
      const page = await ctx.newPage();
      await openTable(page);
      const guide = page.getByRole("region", { name: "Séance guide" });
      note("with storage blocked the table loads and the guide shows", label(size), await guide.isVisible(), "guide visible");
      await guide.getByRole("button", { name: "Got it" }).click();
      await sleep(300);
      note("with storage blocked Got it closes it for the page session", label(size), !(await guide.isVisible()), "hidden");
      await ctx.close();
    }

    // ----- a real drag from a lane onto a pad -----
    {
      const size = SIZES[0];
      const ctx = await newContext(browser, size, blocked);
      const page = await ctx.newPage();
      await openTable(page);
      await page.getByRole("button", { name: "Got it" }).click();
      const lane = page.locator(".lane-surface[data-lane='voice']");
      await lane.scrollIntoViewIfNeeded();
      const lb = await lane.boundingBox();
      if (lb === null) {
        notRun("drag from the voice lane onto a pad", label(size), "no voice lane on this record");
      } else {
        const y = lb.y + lb.height / 2;
        await page.mouse.move(lb.x + lb.width * 0.2, y);
        await page.mouse.down();
        for (let i = 1; i <= 8; i++) await page.mouse.move(lb.x + lb.width * (0.2 + 0.04 * i), y);
        await page.mouse.up();
        await sleep(300);
        const start = Number(await lane.getAttribute("data-phrase-start"));
        const end = Number(await lane.getAttribute("data-phrase-end"));
        note("a real pointer drag selects a stretch of the voice lane", label(size), end > start, `${start.toFixed(3)} to ${end.toFixed(3)} s`);
        // The pads sit below the lane (about 1000 px down at 1280 x 800), so the carry has to scroll the page by itself.
        const pad = page.locator(".pb-pad[data-pad-index='3']");
        const emptyBefore = (await pad.getAttribute("aria-label"))?.endsWith("empty") ?? false;
        await page.evaluate(`window.scrollTo({ top: document.querySelector(".lane-surface[data-lane='voice']").getBoundingClientRect().top + window.scrollY - 100, behavior: "instant" })`);
        await sleep(300);
        const l3 = (await lane.boundingBox())!;
        const sx = l3.x + l3.width * 0.36; // inside the selection (20% to 52%)
        const sy = l3.y + l3.height / 2;
        await page.mouse.move(sx, sy);
        await page.mouse.down();
        const p0 = (await pad.boundingBox())!;
        const tx = p0.x + p0.width / 2;
        for (let i = 1; i <= 6; i++) await page.mouse.move(sx + ((tx - sx) * i) / 6, sy + ((size.height - 8 - sy) * i) / 6);
        let pb = (await pad.boundingBox())!;
        const startedAt = Date.now();
        while (pb.y + pb.height / 2 > size.height - 140 && Date.now() - startedAt < 8000) {
          await sleep(100);
          pb = (await pad.boundingBox())!;
        }
        const scrolled = (await page.evaluate(`window.scrollY`)) as number;
        note("holding the carry at the bottom edge scrolls the pads into view", label(size), pb.y + pb.height / 2 <= size.height - 140, `scrollY ${Math.round(scrolled)}, pad centre at ${Math.round(pb.y + pb.height / 2)} px`);
        const ty = pb.y + pb.height / 2;
        for (let i = 1; i <= 5; i++) await page.mouse.move(tx, size.height - 8 + ((ty - (size.height - 8)) * i) / 5);
        const held = (await page.evaluate(
          `(() => { const p = document.querySelector(".pb-pad"); const s = getComputedStyle(p); const probe = document.createElement("i"); probe.style.color = "var(--glow-voice)"; document.body.appendChild(probe); const c = getComputedStyle(probe).color; probe.remove(); return { style: s.outlineStyle, color: s.outlineColor, width: s.outlineWidth, glow: c, dragging: document.querySelector(".pb-grid").getAttribute("data-dragging") }; })()`,
        )) as { style: string; color: string; width: string; glow: string; dragging: string | null };
        note("while the pointer is held every pad shows the dashed --glow-voice outline", label(size), held.dragging === "true" && held.style === "dashed" && held.color === held.glow, JSON.stringify(held));
        await page.mouse.up();
        await sleep(500);
        const said = await page.locator("[role=status][aria-live=polite]").first().textContent();
        const m = /Pad 4 (filled|replaced) from (.+) ([\d.]+) to ([\d.]+) seconds/.exec(said ?? "");
        const sOk = m !== null && Math.abs(Number(m[3]) - start) <= 0.01 && Math.abs(Number(m[4]) - end) <= 0.01;
        note("the pad holds the selected slice of the voice lane (within 10 ms)", label(size), emptyBefore && sOk, `${said} (selected ${start.toFixed(3)} to ${end.toFixed(3)})`);
        const labelAfter = await pad.getAttribute("aria-label");
        note("the pad is no longer empty", label(size), labelAfter !== null && !labelAfter.endsWith("empty"), String(labelAfter));
        await shot(page, `06-lane-to-pad-drop-${label(size)}.png`);
        await page.evaluate(`window.scrollTo({ top: document.querySelector(".lane-surface[data-lane='voice']").getBoundingClientRect().top + window.scrollY - 100, behavior: "instant" })`);
        await sleep(300);
        // Released outside every pad: nothing changes.
        const before = await page.locator(".pb-pad").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
        const l4 = (await lane.boundingBox())!;
        const sx2 = l4.x + l4.width * 0.36;
        const sy2 = l4.y + l4.height / 2;
        await page.mouse.move(sx2, sy2);
        await page.mouse.down();
        for (let i = 1; i <= 8; i++) await page.mouse.move(sx2, sy2 - 4 - i * 6); // up, away from the lane and the pads
        await page.mouse.up();
        await sleep(400);
        const after = await page.locator(".pb-pad").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
        note("a drag released outside every pad changes no pad", label(size), JSON.stringify(before) === JSON.stringify(after), "pads unchanged");
      }
      await ctx.close();
    }

    note("no request left the Dev_Server origin", "all", blocked.length === 0, blocked.length === 0 ? "none blocked" : blocked.join(", "));
  } finally {
    await browser.close();
  }
}

function writeOutputs(): number {
  const failed = checks.filter((c) => c.status === "failed");
  writeFileSync(join(FIRST_VISIT_DIR, "results.json"), JSON.stringify({ checks, screenshots: shots }, null, 2) + "\n");
  const lines = [
    "# first-visit browser checks",
    "",
    "Run against the local Dev_Server only. Screenshots are viewport captures.",
    "",
    "## Screenshots",
    "",
    ...shots.map((s) => `- ${s}`),
    "",
    `## Checks: ${checks.filter((c) => c.status === "passed").length} passed, ${failed.length} failed, ${checks.filter((c) => c.status === "not-run").length} not run`,
    "",
    ...(failed.length === 0 ? ["No failed checks."] : failed.map((c) => `- FAILED ${c.name} [${c.viewport}]: ${c.detail}`)),
    "",
  ];
  writeFileSync(join(FIRST_VISIT_DIR, "summary.md"), lines.join("\n"));
  return failed.length === 0 ? 0 : 1;
}

export async function runFirstVisitChecks(): Promise<number> {
  const unreachable = await reachable();
  if (unreachable !== null) {
    console.error(`The browser check did not run: the Dev_Server at ${ORIGIN} is not reachable (${unreachable}). Start it yourself; this script starts no server.`);
    return 2;
  }
  try {
    await runAll();
  } catch (e) {
    note("the run finished", "all", false, e instanceof Error ? e.message : String(e));
  }
  return writeOutputs();
}

/** The screenshots come from the same run as the checks. */
export const runFirstVisitShots = runFirstVisitChecks;
