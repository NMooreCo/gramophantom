// Browser checks for guest-spirits, in a real browser (Edge through playwright-core), at 1280 x 800, 768 x 1024 and 360 x 780.
//   npx tsx scripts/check-guest-scenario.ts
// It needs the Dev_Server on http://localhost:5173 (it starts none), opens only that origin, and writes screenshots
// and guest-results.json under .kiro/specs/guest-spirits/checks/ (or the folder in GRAMOPHANTOM_CHECKS_DIR) and nothing else.
// Scenario: on Down Home Blues, borrow the band of a Hot Jazz record (Fletcher Henderson, Money Blues) into a new
// bank, play the pad, record it into the step row, bounce stems, and check the provenance names both records.
// Exit code: 0 all checks passed; 1 a check failed; 2 the Dev_Server is not reachable.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import type { BrowserContext, Download, Page } from "playwright-core";

const ORIGIN = "http://localhost:5173";
const HOST = "columbia-14093-d-down-home-blues";
const GUEST = "columbia-383-d-money-blues";
const SEALED = "columbia-503-d-paddlin-madelin-home";
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = process.env.GRAMOPHANTOM_CHECKS_DIR
  ? resolve(REPO_ROOT, process.env.GRAMOPHANTOM_CHECKS_DIR)
  : join(REPO_ROOT, ".kiro", "specs", "guest-spirits", "checks");
const SIZES = [
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 360, height: 780 },
] as const;
const CLOSING = "This is our reading of US law, not legal advice.";

interface Check {
  id: string;
  status: "passed" | "failed";
  detail: string;
}
const checks: Check[] = [];
const blocked: string[] = [];
function record(id: string, ok: boolean, detail: string): void {
  checks.push({ id, status: ok ? "passed" : "failed", detail });
  console.log(`${ok ? "PASSED " : "FAILED "} ${id}: ${detail}`);
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function ev<T>(page: Page, expression: string): Promise<T> {
  return (await page.evaluate(expression)) as T;
}
async function getJson(path: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${ORIGIN}${path}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`GET ${path} answered ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

async function guardOrigins(context: BrowserContext): Promise<void> {
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (url.startsWith(`${ORIGIN}/`) || url === ORIGIN || /^(data|blob|about):/.test(url)) await route.continue();
    else {
      blocked.push(url);
      await route.abort("blockedbyclient");
    }
  });
}

/** Reads the stored entries of a stored-only ZIP: name and bytes. */
function readZip(buf: Buffer): { name: string; bytes: Buffer }[] {
  const out: { name: string; bytes: Buffer }[] = [];
  let at = 0;
  while (at + 30 <= buf.length && buf.readUInt32LE(at) === 0x04034b50) {
    const size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const extraLen = buf.readUInt16LE(at + 28);
    const name = buf.subarray(at + 30, at + 30 + nameLen).toString("utf8");
    const start = at + 30 + nameLen + extraLen;
    out.push({ name, bytes: buf.subarray(start, start + size) });
    at = start + size;
  }
  return out;
}

/** The peak sample of a 24-bit mono WAV, 0 to 1. */
function wavPeak(bytes: Buffer): number {
  const at = bytes.indexOf(Buffer.from("data"));
  if (at < 0) return -1;
  const size = bytes.readUInt32LE(at + 4);
  let peak = 0;
  for (let i = at + 8; i + 2 < at + 8 + size && i + 2 < bytes.length; i += 3) {
    const v = (bytes[i] as number) | ((bytes[i + 1] as number) << 8) | ((bytes[i + 2] as number) << 16);
    const s = v & 0x800000 ? v - 0x1000000 : v;
    peak = Math.max(peak, Math.abs(s) / 0x800000);
  }
  return peak;
}

async function sizeOf(page: Page, selector: string): Promise<{ w: number; h: number } | null> {
  return ev<{ w: number; h: number } | null>(
    page,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { w: r.width, h: r.height }; })()`,
  );
}

async function openHost(page: Page): Promise<void> {
  await page.goto(`${ORIGIN}/#/record/${HOST}/seance`, { waitUntil: "load", timeout: 30_000 });
  await page.waitForSelector(".st-play:not([disabled])", { timeout: 60_000 });
  await page.waitForSelector(".pb-pad", { timeout: 20_000 });
  await sleep(600);
}

async function scenarioAt(browser: import("playwright-core").Browser, size: { width: number; height: number }, guestUrls: string[], titles: { sealed: string }): Promise<void> {
  const at = `${size.width}x${size.height}`;
  const id = (n: string): string => `${n}@${at}`;
  const shot = async (page: Page, name: string): Promise<void> => {
    await page.screenshot({ path: join(OUT_DIR, `${at}-${name}.png`), fullPage: false });
  };
  const context = await browser.newContext({ viewport: size, acceptDownloads: true });
  await guardOrigins(context);
  const page = await context.newPage();
  const downloads: Download[] = [];
  page.on("download", (d) => downloads.push(d));
  const guestRequests: string[] = [];
  page.on("request", (r) => {
    const p = r.url().replace(ORIGIN, "");
    if (guestUrls.includes(p)) guestRequests.push(p);
  });
  const phone = size.width <= 720;
  try {
    await openHost(page);

    // 1. The Borrow_Button: visible, 44 px, nothing of the guest loaded yet.
    const borrow = page.getByRole("button", { name: "Borrow from another record", exact: true });
    const bs = await sizeOf(page, ".pb-borrow");
    record(id("borrow-button-visible-44px"), bs !== null && bs.w >= 44 && bs.h >= 44 && (await borrow.isVisible()), JSON.stringify(bs));
    record(id("no-guest-audio-before-choice"), guestRequests.length === 0, `${guestRequests.length} guest audio requests`);

    // 2. Opens by keyboard, focus lands on the search field, crates and records show, the sealed record does not.
    await borrow.focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector(".gp .gp-row", { timeout: 20_000 });
    const focusInSearch = await ev<boolean>(page, `(() => { const a = document.activeElement; return !!a && a.tagName === "INPUT" && a.type === "search" && !!a.closest(".gp"); })()`);
    record(id("picker-opens-by-keyboard-focus-on-search"), focusInSearch, `search focused: ${focusInSearch}`);
    const crates = await ev<string[]>(page, `Array.from(document.querySelectorAll(".gp .gp-crate-name")).map((e) => e.textContent || "")`);
    const rows = await ev<string[]>(page, `Array.from(document.querySelectorAll(".gp .gp-row-title")).map((e) => e.textContent || "")`);
    record(id("picker-grouped-by-crate"), crates.length >= 2 && rows.length >= 3, `crates ${JSON.stringify(crates)}, ${rows.length} records`);
    record(id("sealed-record-absent"), !rows.includes(titles.sealed) && !rows.includes("Down Home Blues"), `sealed "${titles.sealed}" and the host are not listed`);
    record(id("no-guest-audio-while-browsing"), guestRequests.length === 0, `${guestRequests.length} guest audio requests`);
    const dlg = await sizeOf(page, ".gp");
    const sw = await ev<{ sw: number; cw: number }>(page, "({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })");
    record(id("picker-fits-width"), dlg !== null && dlg.w <= size.width && sw.sw === sw.cw, `dialog ${dlg?.w}px, page scroll ${sw.sw}/${sw.cw}`);
    await shot(page, "1-picker-record");

    // 3. Search narrows, keeping the crate grouping.
    await page.fill(".gp input[type=search]", "money");
    await sleep(200);
    const narrowed = await ev<string[]>(page, `Array.from(document.querySelectorAll(".gp .gp-row")).map((e) => e.textContent || "")`);
    record(id("search-narrows"), narrowed.length >= 1 && narrowed.every((t) => /money/i.test(t)), JSON.stringify(narrowed));
    await page.fill(".gp input[type=search]", "no such record at all");
    await sleep(150);
    const none = await ev<string>(page, `(document.querySelector(".gp .gp-note[role=status]") || {}).textContent || ""`);
    record(id("search-no-match-message"), none.startsWith("No cleared record matches"), none);
    await page.fill(".gp input[type=search]", "money blues");
    await sleep(150);

    // 4. Pick the record, then the band spirit. The audio is requested once, only now.
    await page.locator(".gp .gp-row", { hasText: "Money Blues" }).first().click();
    await page.waitForSelector(".gp .gp-spirit-row", { timeout: 20_000 });
    record(id("no-guest-audio-before-spirit"), guestRequests.length === 0, `${guestRequests.length} guest audio requests after choosing a record`);
    await shot(page, "2-picker-spirit");
    await page.locator(".gp .gp-spirit-row", { hasText: "band" }).first().click();
    await page.waitForSelector(".gp .cp-bar", { timeout: 60_000 });
    await sleep(300);
    record(id("guest-audio-requested-once"), guestRequests.length === 1, `${guestRequests.length} guest audio request(s): ${JSON.stringify(guestRequests)}`);
    record(id("waveform-drawn"), (await ev<number>(page, `document.querySelectorAll(".gp .cp-bar").length`)) > 10, "stretch waveform bars");
    await shot(page, "3-picker-stretch");

    // 5. Fill a new bank. The dialog closes and focus returns to the Borrow_Button.
    await page.getByRole("button", { name: "Fill a new bank", exact: true }).click();
    await page.waitForSelector(".gp", { state: "detached", timeout: 10_000 }).catch(() => undefined);
    await sleep(300);
    const backOnBorrow = await ev<boolean>(page, `document.activeElement && document.activeElement.classList.contains("pb-borrow")`);
    record(id("focus-returns-to-borrow-button"), backOnBorrow, `focus on the Borrow_Button: ${backOnBorrow}`);
    const guestPads = await ev<number>(page, `document.querySelectorAll(".pb-pad[data-guest='true']").length`);
    const label = await ev<string>(page, `(document.querySelector(".pb-pad[data-guest='true'] .pb-pad-guest") || {}).textContent || ""`);
    record(id("guest-pads-carry-the-record-label"), guestPads >= 1 && /money blues/i.test(label), `${guestPads} guest pads, label "${label}"`);
    await page.locator(".pb-pad[data-guest='true']").first().focus();
    await sleep(200);
    const artist = await ev<string>(page, `(document.querySelector(".pb-artist[data-visible='true']") || {}).textContent || ""`);
    record(id("artist-shows-on-focus"), /fletcher henderson/i.test(artist), `"${artist}"`);
    await page.keyboard.press("Escape");
    await sleep(150);
    const dismissed = await ev<boolean>(page, `!document.querySelector(".pb-artist[data-visible='true']")`);
    record(id("artist-dismisses-with-escape"), dismissed, `artist hidden: ${dismissed}`);
    const hint = await ev<string[]>(page, `Array.from(document.querySelectorAll(".pb-hint-line")).map((e) => e.textContent || "")`);
    record(id("key-and-tempo-hint"), hint.length === 2 && /BPM|tempo unknown/.test(hint.join(" ")) && /key /.test(hint.join(" ")), JSON.stringify(hint));
    const padName = await ev<string>(page, `document.querySelector(".pb-pad[data-guest='true']").getAttribute("aria-label")`);
    record(id("guest-pad-accessible-name"), /band of Money Blues by Fletcher Henderson/.test(padName), padName);
    const padBox = await sizeOf(page, ".pb-pad[data-guest='true']");
    record(id("guest-pad-44px"), padBox !== null && padBox.w >= 44 && padBox.h >= 44, JSON.stringify(padBox));
    await page.evaluate("document.activeElement && document.activeElement.blur && document.activeElement.blur()");
    await shot(page, "4-bank-with-guest-pads");

    // 6. The pad plays: its edge lights on a key hit once the spirit has decoded.
    await page.waitForFunction(`(document.querySelector(".pb-pad[data-guest='true'] .pb-pad-guest") || {}).textContent !== "loading"`, undefined, { timeout: 30_000 }).catch(() => undefined);
    const flash = await ev<number>(
      page,
      `(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", code: "Digit1", bubbles: true })); const on = document.querySelectorAll(".pb-pad[data-flash=true]").length; window.dispatchEvent(new KeyboardEvent("keyup", { key: "1", code: "Digit1", bubbles: true })); return on; })()`,
    );
    record(id("guest-pad-plays-from-its-key"), flash >= 1, `${flash} pads flashing on key 1`);

    // 7. Record two hits into the step row, put scene A on the dance card.
    if (phone) {
      await page.click("#st-tab-roll");
      await sleep(200);
    }
    await page.locator(".st-play").click({ timeout: 10_000 });
    await sleep(400);
    await page.locator(".psr-record").click({ timeout: 10_000 });
    await page.evaluate("document.activeElement && document.activeElement.blur && document.activeElement.blur()");
    await page.keyboard.press("1");
    await sleep(700);
    await page.keyboard.press("1");
    await sleep(500);
    await page.locator(".st-play").click({ timeout: 10_000 });
    await sleep(400);
    const cells = await ev<string[]>(page, `Array.from(document.querySelectorAll(".psr-cell[data-on='true']")).map((el) => el.getAttribute("aria-label") || "")`);
    record(id("guest-hit-recorded-into-step-row"), cells.some((c) => /^Bank B pad 1 \(1\)/.test(c)), JSON.stringify(cells));
    if (phone) {
      await page.click("#st-tab-dance");
      await sleep(200);
    }
    await page.locator(".dc-bar").getByRole("button", { name: "Add section", exact: true }).click({ timeout: 10_000 });
    await sleep(300);

    // 8. Bounce stems: US-use confirmation first, then the zip.
    downloads.length = 0;
    await page.getByRole("button", { name: "Bounce stems", exact: true }).click({ timeout: 10_000 });
    const confirmShown = await page.locator(".confirm-us__yes").isVisible();
    record(id("us-use-confirmation-first"), confirmShown, `confirmation visible: ${confirmShown}`);
    const reqsBeforeConfirm = guestRequests.length;
    await page.locator(".confirm-us__yes").click({ timeout: 10_000 });
    await page.waitForSelector("[class*='bounce-dialog__status--']", { timeout: 240_000 });
    await sleep(800);
    const phase = await ev<string>(page, `document.querySelector("[class*='bounce-dialog__status--']").className`);
    record(id("stem-bounce-done"), phase.includes("status--done"), phase);
    await shot(page, "5-bounce-stems-done");
    const zip = downloads.find((d) => d.suggestedFilename().endsWith(".zip"));
    if (zip === undefined) {
      record(id("stem-zip-delivered"), false, `downloads: ${JSON.stringify(downloads.map((d) => d.suggestedFilename()))}`);
    } else {
      const entries = readZip(readFileSync((await zip.path()) as string));
      const names = entries.map((e) => e.name);
      record(id("stem-zip-delivered"), entries.length >= 2, JSON.stringify(names));
      const guestTrack = entries.find((e) => e.name.includes("Money Blues") && e.name.endsWith(".wav"));
      record(id("guest-track-named-with-guest-record"), guestTrack !== undefined && /Fletcher Henderson/.test(guestTrack.name) && /song-bank-b/.test(guestTrack.name), guestTrack?.name ?? "no guest track");
      record(id("guest-track-has-sound"), guestTrack !== undefined && wavPeak(guestTrack.bytes) > 0.001, `peak ${guestTrack === undefined ? "n/a" : wavPeak(guestTrack.bytes).toFixed(3)}`);
      const hostWavs = entries.filter((e) => e.name.endsWith(".wav") && !e.name.includes("Money Blues"));
      record(id("no-wav-mixes-two-records"), hostWavs.every((e) => /Down Home Blues/.test(e.name)), JSON.stringify(hostWavs.map((e) => e.name)));
      const prov = entries.find((e) => e.name.endsWith(".txt"));
      const text = prov?.bytes.toString("utf8") ?? "";
      const iHost = text.indexOf("Title: Down Home Blues");
      const iGuest = text.indexOf("Title: Money Blues");
      record(id("provenance-names-host-then-guest"), iHost >= 0 && iGuest > iHost, `host at ${iHost}, guest at ${iGuest}`);
      record(id("provenance-one-closing-sentence"), text.split(CLOSING).length - 1 === 1, `${text.split(CLOSING).length - 1} closing sentence(s)`);
      record(id("provenance-has-source-and-rule"), (text.match(/Recording rule:/g) ?? []).length === 2 && (text.match(/Transfer:/g) ?? []).length === 2, "two records, each with its rule and transfer credit");
      void reqsBeforeConfirm;
    }
    await page.keyboard.press("Escape").catch(() => undefined);
    const sw2 = await ev<{ sw: number; cw: number }>(page, "({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })");
    record(id("no-sideways-scroll"), sw2.sw === sw2.cw, `${sw2.sw}/${sw2.cw}`);
  } catch (e) {
    record(id("scenario"), false, `error: ${e instanceof Error ? e.message : String(e)}`);
    await page.screenshot({ path: join(OUT_DIR, `${at}-error.png`) }).catch(() => undefined);
  } finally {
    await context.close().catch(() => undefined);
  }
}

/** A saved version 3 Project whose guest is sealed today: the pads read unavailable and the table still works. */
async function unavailableAt(browser: import("playwright-core").Browser, size: { width: number; height: number }, sealedTitle: string): Promise<void> {
  const at = `${size.width}x${size.height}`;
  const id = (n: string): string => `${n}@${at}`;
  const pads = Array.from({ length: 16 }, (_, i) =>
    i === 0
      ? {
          slice: { lane: "voice", start: 0.5, end: 1.0, record: SEALED },
          settings: { pitch: 0, gainDb: 0, attackMs: 3, releaseMs: 10, cutoffHz: 18000, warblePct: 0, mode: "one-shot", reverse: false, choke: null },
          label: "voice 1",
        }
      : null,
  );
  const project = {
    format: "gramophantom-project",
    schemaVersion: 3,
    recordId: HOST,
    tempo: 100,
    banks: [{ id: "b1", name: "Paddlin Madelin", pads }],
    scenes: Array.from({ length: 8 }, () => null),
    song: [],
    patches: [],
    guests: [{ id: SEALED, title: sealedTitle, artist: "A Band", stems: ["voice"] }],
  };
  const context = await browser.newContext({ viewport: size });
  await guardOrigins(context);
  await context.addInitScript(`if (!localStorage.getItem("gp-seeded")) { localStorage.setItem("gp-seeded", "1"); localStorage.setItem("gramophantom.project.${HOST}", ${JSON.stringify(JSON.stringify(project))}); }`);
  const page = await context.newPage();
  const audio: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/audio/") && r.url().includes(SEALED)) audio.push(r.url());
  });
  try {
    await openHost(page);
    await page.waitForFunction(`document.querySelector(".pb-pad[data-unavailable='true']")`, undefined, { timeout: 20_000 });
    const text = await ev<string>(page, `(document.querySelector(".pb-pad[data-unavailable='true'] .pb-pad-guest") || {}).textContent || ""`);
    const name = await ev<string>(page, `document.querySelector(".pb-pad[data-unavailable='true']").getAttribute("aria-label")`);
    record(id("unavailable-guest-pad-reads-unavailable"), text === "unavailable" && /unavailable, silent/.test(name), `"${text}" / ${name}`);
    const usable = await ev<boolean>(page, `!document.querySelector(".st-play").disabled`);
    record(id("load-not-failed-by-unavailable-guest"), usable, `table usable: ${usable}`);
    record(id("no-audio-for-unavailable-guest"), audio.length === 0, `${audio.length} audio requests for the sealed record`);
    await page.screenshot({ path: join(OUT_DIR, `${at}-6-unavailable-pad.png`) });
  } catch (e) {
    record(id("unavailable"), false, `error: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    await context.close().catch(() => undefined);
  }
}

async function main(): Promise<number> {
  mkdirSync(OUT_DIR, { recursive: true });
  try {
    const res = await fetch(`${ORIGIN}/`, { signal: AbortSignal.timeout(10_000) });
    if (res.status !== 200) throw new Error(`GET / answered ${res.status}`);
  } catch (e) {
    console.error(`The guest check did not run: the Dev_Server at ${ORIGIN} is not reachable (${e instanceof Error ? e.message : String(e)}). This script starts no server.`);
    return 2;
  }
  const guestDetail = (await getJson(`/api/records/${GUEST}`)) as { stems?: { kind: string; url: string }[] };
  const guestUrls = (guestDetail.stems ?? []).map((s) => s.url);
  const arrivals = (await getJson("/api/arrivals?year=2027")) as { records: { id: string; title: string }[] };
  const sealedTitle = arrivals.records.find((r) => r.id === SEALED)?.title ?? "Paddlin' Madelin Home";
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    for (const size of SIZES) {
      await scenarioAt(browser, size, guestUrls, { sealed: sealedTitle });
      await unavailableAt(browser, size, sealedTitle);
    }
  } finally {
    await browser.close().catch(() => undefined);
  }
  record("only-the-dev-server-origin", blocked.length === 0, `${blocked.length} blocked request(s) ${JSON.stringify(blocked.slice(0, 3))}`);
  const failed = checks.filter((c) => c.status === "failed");
  writeFileSync(
    join(OUT_DIR, "guest-results.json"),
    `${JSON.stringify({ origin: ORIGIN, host: HOST, guest: GUEST, at: new Date().toISOString(), summary: { total: checks.length, passed: checks.length - failed.length, failed: failed.length }, checks }, null, 2)}\n`,
    "utf8",
  );
  console.log(`\n${checks.length - failed.length} of ${checks.length} checks passed.`);
  return failed.length === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
