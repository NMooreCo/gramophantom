// song-shelf browser checks and screenshots (task 11.1). Drives the installed Edge through
// playwright-core against the running Dev_Server at http://localhost:5173. Starts no server and aborts
// every request to another origin.
//
//   npx tsx scripts/song-shelf-checks.ts [--out <folder>]
//
// Output folder: --out, else GRAMOPHANTOM_CHECKS_DIR, else .kiro/specs/song-shelf/checks/. It receives
// shelf-results.json and one viewport screenshot of the shelf per size (never a full-page capture).
//
// Scenario on the Check_Record, per size: write three Takes with "Write another take", rename one,
// delete one and press Undo, reload and find all three rows, then (at 1280 wide) bounce one and check
// the downloaded names hold its Song_Tag. Also: the list is one Tab stop, the keyboard switches songs,
// no sideways page scroll, controls are 44 by 44 px at 360 wide, and the layout-shift observer reports
// 0 for the shelf.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, Download, Page } from "playwright-core";
import { songTag } from "../src/app/audio/songTag.ts";

const ORIGIN = "http://localhost:5173";
const RECORD = "columbia-14093-d-down-home-blues";
const SIZES = [
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 360, height: 780 },
] as const;
const NEW_NAME = "Checked take";

function outDir(): string {
  const i = process.argv.indexOf("--out");
  const flag = i >= 0 ? process.argv[i + 1] : undefined;
  if (flag !== undefined && flag !== "") return resolve(flag);
  const env = process.env.GRAMOPHANTOM_CHECKS_DIR;
  if (env !== undefined && env !== "") return resolve(env);
  return join(dirname(fileURLToPath(import.meta.url)), "..", ".kiro", "specs", "song-shelf", "checks");
}
const OUT_DIR = outDir();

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
  // Records every layout shift with the nearest shelf ancestor of each moved node, from the first paint on.
  await context.addInitScript(`(() => {
    window.__shifts = [];
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.hadRecentInput) continue;
          const inShelf = (e.sources || []).some((s) => {
            const n = s.node;
            const el = n && n.nodeType === 1 ? n : n && n.parentElement;
            return !!el && typeof el.closest === "function" && el.closest(".sh") !== null;
          });
          window.__shifts.push({ value: e.value, inShelf });
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch (err) {}
  })()`);
  return context;
}

/** Opens the séance table on the record in Arrange mode, where the shelf lives. */
async function openArrange(page: Page): Promise<void> {
  await page.goto(`${ORIGIN}/#/record/${encodeURIComponent(RECORD)}/seance`);
  await page.waitForSelector(".mb-tab", { timeout: 30000 });
  // Every lane settles first, so a Take measures the decoded stems.
  await page.waitForFunction(`document.querySelectorAll(".pb-pad").length === 16`, undefined, { timeout: 30000 });
  await sleep(1500);
  await page.getByRole("tab", { name: "Arrange" }).click();
  await page.waitForSelector(".sh", { timeout: 15000 });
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

async function names(page: Page): Promise<string[]> {
  return (await page.locator(".sh-row .sh-name").allTextContents()).map((t) => t.trim());
}

async function activeName(page: Page): Promise<string> {
  return ((await page.locator('.sh-row[data-active="true"] .sh-name').first().textContent()) ?? "").trim();
}

async function checksAt(browser: Browser, size: { width: number; height: number }, checks: Check[], blocked: string[]): Promise<void> {
  const vp = label(size);
  const rec = (name: string, ok: boolean, detail: string): void => {
    checks.push({ name, viewport: vp, status: ok ? "passed" : "failed", detail });
  };
  const context = await newContext(browser, size, blocked);
  const page = await context.newPage();
  const downloads: Download[] = [];
  page.on("download", (d) => downloads.push(d));
  const step = async (name: string, fn: () => Promise<[boolean, string]>): Promise<void> => {
    try {
      const [ok, detail] = await fn();
      rec(name, ok, detail);
    } catch (e) {
      rec(name, false, `error: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
  };
  try {
    await openArrange(page);
    const take = page.getByRole("button", { name: /^Write another take/ });

    await step("write-three-takes", async () => {
      for (let i = 0; i < 3; i++) {
        await take.click();
        await sleep(600);
      }
      const rows = await names(page);
      const count = (await page.locator(".sh-count").textContent())?.trim() ?? "";
      return [rows.length === 3 && new Set(rows).size === 3, `${rows.length} rows: ${rows.join(" | ")}; "${count}"`];
    });

    await step("rename-one", async () => {
      await page.getByRole("button", { name: /^Rename, / }).click();
      const field = page.locator(".sh-input");
      await field.fill(NEW_NAME);
      await field.press("Enter");
      await sleep(300);
      const rows = await names(page);
      return [rows.includes(NEW_NAME) && rows.length === 3, rows.join(" | ")];
    });

    await step("delete-and-undo", async () => {
      const before = await names(page);
      await page.getByRole("button", { name: /^Delete, / }).click();
      await sleep(300);
      const during = await names(page);
      // The shelf's own Undo; the Scene strip's "Undo" and the Pad_Step_Row's "Undo take" also start with "Undo".
      await page.getByRole("button", { name: /^Undo, bring back / }).click();
      await sleep(300);
      const after = await names(page);
      const same = [...before].sort().join("|") === [...after].sort().join("|");
      return [during.length === before.length - 1 && same, `${before.length} > ${during.length} > ${after.length}`];
    });

    await step("keyboard-switching", async () => {
      const tabStops = await page.locator('.sh-pick[tabindex="0"]').count();
      await page.locator('.sh-pick[tabindex="0"]').focus();
      const start = await activeName(page);
      // Down from any row but the last; the last row (where delete-and-undo leaves the focus) moves Up.
      const list = await names(page);
      const atLast = list.indexOf(start) === list.length - 1;
      await page.keyboard.press(atLast ? "ArrowUp" : "ArrowDown");
      await page.keyboard.press("Enter");
      await sleep(400);
      const a = await activeName(page);
      await page.keyboard.press("Home");
      await page.keyboard.press("Space");
      await sleep(400);
      const b = await activeName(page);
      const first = (await names(page))[0] ?? "";
      const moved = a !== start;
      return [tabStops === 1 && moved && b === first, `${tabStops} tab stop; active ${start} > ${a} > ${b}`];
    });

    await step("reload-keeps-all-three", async () => {
      await sleep(500);
      await page.reload();
      await page.waitForSelector(".mb-tab", { timeout: 30000 });
      await page.getByRole("tab", { name: "Arrange" }).click();
      await page.waitForSelector(".sh", { timeout: 15000 });
      const rows = await names(page);
      return [rows.length === 3 && rows.includes(NEW_NAME), `${rows.length} rows after reload: ${rows.join(" | ")}`];
    });

    await step("no-sideways-scroll", async () => {
      const w = (await page.evaluate(
        `({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })`,
      )) as { scrollWidth: number; clientWidth: number };
      return [w.scrollWidth === w.clientWidth, `scrollWidth ${w.scrollWidth}, clientWidth ${w.clientWidth}`];
    });

    // The edited time shows in full on every row: not cut by an ellipsis and inside its row button.
    await step("edited-time-in-full", async () => {
      const bad = (await page.evaluate(`(() => {
        const out = [];
        const rows = document.querySelectorAll(".sh-row");
        for (const row of rows) {
          const t = row.querySelector(".sh-meta-time");
          const pick = row.querySelector(".sh-pick");
          if (!t || !pick) continue;
          const tr = t.getBoundingClientRect();
          const pr = pick.getBoundingClientRect();
          const cut = t.scrollWidth > t.clientWidth + 0.5 || tr.right > pr.right + 0.5 || tr.width === 0;
          if (cut) out.push((t.textContent || "").trim() + " (right " + Math.round(tr.right) + " > " + Math.round(pr.right) + ")");
        }
        return { bad: out, count: rows.length };
      })()`)) as { bad: string[]; count: number };
      return [bad.count > 0 && bad.bad.length === 0, bad.bad.length === 0 ? `${bad.count} rows, every edited time in full` : bad.bad.join("; ")];
    });

    // With three songs the shelf must not hold a large blank area under its buttons.
    await step("no-blank-area-under-buttons", async () => {
      const m = (await page.evaluate(`(() => {
        const sh = document.querySelector(".sh");
        const actions = document.querySelector(".sh-actions");
        const status = document.querySelector(".sh-status");
        if (!sh || !actions || !status) return null;
        const st = status.getBoundingClientRect();
        const below = sh.getBoundingClientRect().bottom - actions.getBoundingClientRect().bottom;
        return { below, statusH: st.height, rows: document.querySelectorAll(".sh-row").length };
      })()`)) as { below: number; statusH: number; rows: number } | null;
      if (m === null) return [false, "shelf parts not found"];
      // One text line of status plus the shelf's own padding; a reserved row (64 px) would fail.
      return [m.rows === 3 && m.below <= 64, `${m.rows} rows, ${Math.round(m.below)} px under the buttons (status ${Math.round(m.statusH)} px), limit 64`];
    });

    if (size.width === 360) {
      await step("controls-44-by-44", async () => {
        const small = (await page.evaluate(`(() => {
          const out = [];
          for (const el of document.querySelectorAll(".sh button, .sh input")) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (r.width < 43.5 || r.height < 43.5) out.push((el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40) + " " + Math.round(r.width) + "x" + Math.round(r.height));
          }
          return out;
        })()`)) as string[];
        return [small.length === 0, small.length === 0 ? "every shelf control is at least 44 x 44 px" : small.join("; ")];
      });
    }

    if (size.width === 1280) {
      await step("bounce-one-with-song-tag", async () => {
        const name = await activeName(page);
        const row = (await names(page)).indexOf(name);
        const takeNo = /^Take (\d+)$/.exec(name);
        const tag = songTag(name, takeNo === null ? null : Number(takeNo[1]), 40);
        downloads.length = 0;
        await page.getByRole("button", { name: "Bounce song", exact: true }).first().click();
        await page.locator(".confirm-us__yes").click();
        await page.waitForFunction(
          `/Saved the bounce|could not|cancelled|refused|not on the table/i.test(document.querySelector(".bounce-dialog__status")?.textContent ?? "")`,
          undefined,
          { timeout: 240000 },
        );
        const status = ((await page.locator(".bounce-dialog__status").textContent()) ?? "").trim();
        await page.locator(".bounce-dialog__close").click();
        await sleep(500);
        const files = downloads.map((d) => d.suggestedFilename());
        const tagged = files.length > 0 && files.every((f) => f.toLowerCase().includes(tag));
        // A song named "Take 1" (take 1) must give song-take-1.wav, with the take once, not take-1-take-1.
        const named = name !== "Take 1" || (files.some((f) => f.toLowerCase().endsWith("song-take-1.wav")) && !files.some((f) => /take-1-take-1/i.test(f)));
        return [/Saved the bounce/.test(status) && tagged && named, `song "${name}" (row ${row + 1}), tag "${tag}", files ${JSON.stringify(files)}; ${status}`];
      });
    }

    await step("no-layout-shift-in-shelf", async () => {
      const s = (await page.evaluate(`window.__shifts`)) as { value: number; inShelf: boolean }[];
      const mine = s.filter((x) => x.inShelf);
      const total = mine.reduce((a, x) => a + x.value, 0);
      return [mine.length === 0, `${mine.length} shifts in the shelf (sum ${total.toFixed(4)}); ${s.length} on the page`];
    });

    // The screenshot: a viewport capture with the shelf just below the plate.
    await scrollBelowPlate(page, ".sh");
    await page.screenshot({ path: join(OUT_DIR, `shelf-${vp}.png`), fullPage: false });
  } catch (e) {
    rec("open-arrange", false, `error: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
  } finally {
    await context.close();
  }
}

export async function runSongShelfChecks(): Promise<number> {
  mkdirSync(OUT_DIR, { recursive: true });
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
  writeFileSync(
    join(OUT_DIR, "shelf-results.json"),
    JSON.stringify({ record: RECORD, origin: ORIGIN, blockedRequests: blocked.length, checks }, null, 2) + "\n",
  );
  for (const c of checks) console.log(`${c.status.padEnd(7)} ${c.viewport.padEnd(9)} ${c.name}: ${c.detail}`);
  console.log(failed.length === 0 ? "All song-shelf checks passed." : `${failed.length} song-shelf check(s) failed or did not run.`);
  return failed.length === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runSongShelfChecks().then(
    (code) => process.exit(code),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
