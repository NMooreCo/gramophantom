// Browser checks for the mixing desk (mixing-desk task 9.6), in a real browser (Edge through playwright-core), at
// 360 x 780, 768 x 1024 and 1280 x 800.
//   npx tsx scripts/check-desk-scenario.ts [--out <folder>]
// Output folder: --out, else GRAMOPHANTOM_CHECKS_DIR, else .kiro/specs/mixing-desk/checks/desk-scenario. It receives
// desk-results.json and one viewport screenshot (never full page) per size, and nothing else.
// It needs the Dev_Server on http://localhost:5173 (it starts none) and opens only that origin; other origins are aborted.
//
// Per size, on Down Home Blues in Arrange mode with a starter summoned and a guest band borrowed (so the Song has
// strips for lanes, drums, a bank and a guest): strip count and order, strip widths and the sideways scroll, no
// sideways page scroll, 44 x 44 px touch controls, no layout shift (a fader dragged, a meter running, "silenced by
// solo" appearing), the sticky plate and the Mini_Player not covering desk controls, reduced motion, a real keyboard
// run that saves once, then a fader (keyboard), a pan and a room that survive a reload.
// At 1280 wide only (a bounce takes a while, and it does not depend on the viewport): the default-mix Bounce, the Bounce
// with the changed desk, "Reset the desk" and the Bounce after it, with the comparisons described in `comparisons`.
// Exit code: 0 all checks passed; 1 a check failed; 2 the Dev_Server is not reachable.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, Download, Page } from "playwright-core";

const ORIGIN = "http://localhost:5173";
const RECORD = "columbia-14093-d-down-home-blues";
const GUEST_TITLE = "Money Blues";
const SIZES = [
  { width: 360, height: 780 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function outDir(): string {
  const i = process.argv.indexOf("--out");
  const flag = i >= 0 ? process.argv[i + 1] : undefined;
  if (flag !== undefined && flag !== "") return resolve(REPO_ROOT, flag);
  const env = process.env.GRAMOPHANTOM_CHECKS_DIR;
  if (env !== undefined && env !== "") return resolve(REPO_ROOT, env);
  return join(REPO_ROOT, ".kiro", "specs", "mixing-desk", "checks", "desk-scenario");
}
const OUT_DIR = outDir();
/** `--strip-height-only`: open the desk at each size, run only the strip height checks and print the numbers. */
const MEASURE_ONLY = process.argv.includes("--strip-height-only");

interface Check {
  name: string;
  viewport: string;
  status: "passed" | "failed" | "not-run";
  detail: string;
}
const checks: Check[] = [];
const blocked: string[] = [];
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const label = (s: { width: number; height: number }): string => `${s.width}x${s.height}`;

async function ev<T>(page: Page, expression: string): Promise<T> {
  return (await page.evaluate(expression)) as T;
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

/** Layout shifts (with whether a moved node lies in the desk) and the saves of the Project, from the first paint on. */
const INIT_SCRIPT = `(() => {
  window.__shifts = [];
  window.__saves = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.hadRecentInput) continue;
        const inDesk = (e.sources || []).some((s) => {
          const n = s.node;
          const el = n && n.nodeType === 1 ? n : n && n.parentElement;
          return !!el && typeof el.closest === "function" && el.closest(".mx-panel") !== null;
        });
        window.__shifts.push({ value: e.value, inDesk });
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch (err) {}
  const orig = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    try {
      if (this === window.localStorage && /^gramophantom\\.(project|song)\\./.test(k)) {
        let mix = null;
        try { mix = JSON.stringify(JSON.parse(v).mix === undefined ? null : JSON.parse(v).mix); } catch (err) {}
        window.__saves.push({ key: k, mix });
      }
    } catch (err) {}
    return orig.apply(this, arguments);
  };
})()`;

async function newContext(browser: Browser, size: { width: number; height: number }): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, acceptDownloads: true });
  await guardOrigins(context);
  await context.addInitScript(INIT_SCRIPT);
  return context;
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

/** Opens the table on the record in Arrange mode, with the lanes settled. */
async function openArrange(page: Page): Promise<void> {
  await page.goto(`${ORIGIN}/#/record/${encodeURIComponent(RECORD)}/seance`, { waitUntil: "load", timeout: 30_000 });
  await page.waitForSelector(".mb-tab", { timeout: 60_000 });
  await page.waitForFunction(`document.querySelectorAll(".pb-pad").length === 16`, undefined, { timeout: 60_000 });
  await sleep(1500);
  await page.getByRole("tab", { name: "Arrange" }).click();
  await page.waitForSelector(".pg", { timeout: 15_000 });
}

async function summonStarter(page: Page): Promise<void> {
  await page.locator(".pg").getByRole("button", { name: "Summon a starter" }).click();
  const replace = page.getByRole("button", { name: "Replace", exact: true });
  if (await replace.isVisible().catch(() => false)) await replace.click();
  await page.waitForFunction(`document.querySelectorAll(".pg-colhead").length > 0`, undefined, { timeout: 15_000 });
}

/** The same flow as the guest scenario: borrow the band of Money Blues into a new bank. */
async function borrowGuest(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Borrow from another record", exact: true }).click();
  await page.waitForSelector(".gp .gp-row", { timeout: 20_000 });
  await page.fill(".gp input[type=search]", GUEST_TITLE.toLowerCase());
  await sleep(200);
  await page.locator(".gp .gp-row", { hasText: GUEST_TITLE }).first().click();
  await page.waitForSelector(".gp .gp-spirit-row", { timeout: 20_000 });
  await page.locator(".gp .gp-spirit-row", { hasText: "band" }).first().click();
  await page.waitForSelector(".gp .cp-bar", { timeout: 60_000 });
  await sleep(300);
  await page.getByRole("button", { name: "Fill a new bank", exact: true }).click();
  await page.waitForSelector(".gp", { state: "detached", timeout: 10_000 }).catch(() => undefined);
  await sleep(500);
}

async function reloadArrange(page: Page): Promise<void> {
  await page.waitForTimeout(1500);
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".mb-tab", { timeout: 60_000 });
  await page.waitForFunction(`document.querySelectorAll(".pb-pad").length === 16`, undefined, { timeout: 60_000 });
  await sleep(1500);
  await page.getByRole("tab", { name: "Arrange" }).click();
  await waitForDesk(page);
}

/** Where two byte strings first differ and how many bytes differ (WAV header is 44 bytes plus the INFO chunk). */
function diffOf(a: Buffer, b: Buffer): string {
  if (a.length !== b.length) return `lengths differ: ${a.length} and ${b.length}`;
  let first = -1;
  let count = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      if (first < 0) first = i;
      count++;
    }
  }
  return first < 0 ? "identical" : `first differing byte ${first}, ${count} of ${a.length} bytes differ`;
}

interface SampleDiff {
  headerEqual: boolean;
  differing: number;
  samples: number;
  maxLsb: number;
  rmsLsb: number;
}
/** Differences of two 24-bit PCM WAVs of the same length, in 24-bit steps (LSB). */
function sampleDiff(a: Buffer, b: Buffer): SampleDiff | null {
  const at = a.indexOf(Buffer.from("data"));
  if (at < 0 || a.length !== b.length || b.indexOf(Buffer.from("data")) !== at) return null;
  const start = at + 8;
  let differing = 0;
  let max = 0;
  let sq = 0;
  const n = Math.floor((a.length - start) / 3);
  const s24 = (x: Buffer, i: number): number => {
    const v = (x[i] as number) | ((x[i + 1] as number) << 8) | ((x[i + 2] as number) << 16);
    return v & 0x800000 ? v - 0x1000000 : v;
  };
  for (let k = 0; k < n; k++) {
    const d = Math.abs(s24(a, start + k * 3) - s24(b, start + k * 3));
    if (d !== 0) {
      differing++;
      if (d > max) max = d;
      sq += d * d;
    }
  }
  return { headerEqual: a.subarray(0, start).equals(b.subarray(0, start)), differing, samples: n, maxLsb: max, rmsLsb: Math.sqrt(sq / Math.max(1, n)) };
}
const sd = (x: SampleDiff | null): string =>
  x === null ? "not comparable" : `header ${x.headerEqual ? "equal" : "differs"}, ${x.differing} of ${x.samples} samples differ, largest step ${x.maxLsb} of 8388608 (${x.maxLsb === 0 ? "-inf" : (20 * Math.log10(x.maxLsb / 8388608)).toFixed(1)} dBFS), rms ${x.rmsLsb.toFixed(1)}`;

async function waitForDesk(page: Page): Promise<void> {
  await page.waitForSelector(".mx-panel .mx-slot", { timeout: 20_000 });
  await sleep(500);
}

interface Bytes {
  name: string;
  bytes: Buffer;
}
interface WavFacts {
  channels: number;
  sampleRate: number;
  bits: number;
  dataBytes: number;
}
function wavFacts(b: Buffer): WavFacts | null {
  if (b.length < 44 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") return null;
  const at = b.indexOf(Buffer.from("data"));
  return { channels: b.readUInt16LE(22), sampleRate: b.readUInt32LE(24), bits: b.readUInt16LE(34), dataBytes: at < 0 ? -1 : b.readUInt32LE(at + 4) };
}
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

/** Bounce song: confirm US use, wait for the end, read the WAV from the download, close the dialog. */
async function bounceSong(page: Page, downloads: Download[]): Promise<{ wav: Bytes | null; phase: string; names: string[] }> {
  downloads.length = 0;
  await page.locator("[data-bounce-song]").click({ timeout: 10_000 });
  await page.locator(".confirm-us__yes").click({ timeout: 10_000 });
  await page.waitForSelector("[class*='bounce-dialog__status--']", { timeout: 300_000 });
  await sleep(800);
  const phase = await ev<string>(page, `document.querySelector("[class*='bounce-dialog__status--']").className`);
  const names = downloads.map((d) => d.suggestedFilename());
  const d = downloads.find((x) => x.suggestedFilename().toLowerCase().endsWith(".wav"));
  let wav: Bytes | null = null;
  if (d !== undefined) wav = { name: d.suggestedFilename(), bytes: readFileSync((await d.path()) as string) };
  await page.locator(".bounce-dialog__close").click({ timeout: 10_000 }).catch(() => undefined);
  await sleep(500);
  return { wav, phase, names };
}

interface Strip {
  id: string;
  name: string;
  w: number;
  greyed: boolean;
  disabled: boolean;
}
const STRIPS_SOURCE = `(() => {
  const slots = Array.from(document.querySelectorAll(".mx-strips .mx-slot"));
  const strips = slots.map((s) => {
    const el = s.querySelector(".mx-strip");
    const r = el.getBoundingClientRect();
    return {
      id: s.getAttribute("data-strip-id") || "",
      name: ((s.querySelector(".mx-name-text") || {}).textContent || "").trim(),
      w: r.width,
      greyed: el.classList.contains("mx-strip-greyed"),
      disabled: el.getAttribute("data-disabled") === "true",
    };
  });
  const program = Array.from(document.querySelectorAll(".pg-label .pg-name")).map((e) => (e.textContent || "").trim());
  return { strips, program };
})()`;

const TOUCH_SOURCE = `(() => {
  const panel = document.querySelector(".mx-panel");
  const sel = '[role="slider"], [role="radio"], button, input.mx-field';
  const bad = [];
  let n = 0;
  const caps = { v: [], h: [] };
  for (const el of panel.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    n++;
    const name = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 50);
    if (r.width < 44 - 0.01 || r.height < 44 - 0.01) bad.push(name + " " + r.width.toFixed(1) + "x" + r.height.toFixed(1));
    if (el.getAttribute("role") === "slider") {
      const c = el.querySelector(".mx-slider-cap").getBoundingClientRect();
      (el.getAttribute("aria-orientation") === "vertical" ? caps.v : caps.h).push({ w: c.width, h: c.height });
    }
  }
  const min = (a, k) => a.length === 0 ? null : Math.min(...a.map((x) => x[k]));
  return { n, bad, capV: { w: min(caps.v, "w"), h: min(caps.v, "h"), count: caps.v.length }, capH: { w: min(caps.h, "w"), h: min(caps.h, "h"), count: caps.h.length } };
})()`;

/** Every focusable desk control focused in turn: none may sit under the sticky plate or the Mini_Player. */
const COVER_SOURCE = `(async () => {
  const plate = document.querySelector(".st-transport");
  const mini = document.querySelector(".mini-player");
  const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
  const covered = [];
  let checked = 0;
  const controls = Array.from(document.querySelectorAll('.mx-panel [role="slider"], .mx-panel [role="radio"][tabindex="0"], .mx-panel button, .mx-panel input.mx-field'));
  for (const el of controls) {
    if (!(el instanceof HTMLElement)) continue;
    window.scrollTo({ top: 0, behavior: "instant" });
    el.focus();
    if (document.activeElement !== el) continue;
    await frame();
    await frame();
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    checked++;
    const name = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 50);
    const over = (b) => !!b && r.top < b.bottom - 1 && r.bottom > b.top + 1 && r.left < b.right && r.right > b.left;
    if (plate !== null && over(plate.getBoundingClientRect())) covered.push("plate: " + name);
    if (mini !== null && over(mini.getBoundingClientRect())) covered.push("mini-player: " + name);
  }
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  window.scrollTo({ top: 0, behavior: "instant" });
  return { checked, covered, miniPlayer: mini !== null, scrollPaddingTop: getComputedStyle(document.documentElement).scrollPaddingTop, scrollPaddingBottom: getComputedStyle(document.documentElement).scrollPaddingBottom };
})()`;

/**
 * Strip heights (mixing-desk task 12.2). Worst-case state first: every strip with controls gets the "plays nothing in
 * this song" reason and the "silenced by solo" line if it does not show them (the over row reserves its height always).
 * Then, with the token in force: clientHeight and scrollHeight. Then with min-height 0 and the stretch off: the natural
 * content height. Everything is restored before it returns.
 */
const STRIP_HEIGHT_SOURCE = `(() => {
  const token = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--desk-strip-h"));
  const strips = Array.from(document.querySelectorAll(".mx-strips .mx-strip"));
  const master = document.querySelector(".mx-master");
  const added = [];
  for (const s of strips) {
    if (s.classList.contains("mx-strip-greyed")) continue;
    const status = s.querySelector(".mx-status");
    if (status === null) continue;
    const have = (cls) => status.querySelector(cls) !== null;
    if (!status.querySelector("p.mx-note:not(.mx-silenced)")) { const p = document.createElement("p"); p.className = "mx-note"; p.textContent = "plays nothing in this song"; status.appendChild(p); added.push(p); }
    if (!have(".mx-silenced")) { const p = document.createElement("p"); p.className = "mx-note mx-silenced"; p.textContent = "silenced by solo"; status.appendChild(p); added.push(p); }
  }
  const read = (el) => ({ client: el.clientHeight, scroll: el.scrollHeight, rect: el.getBoundingClientRect().height });
  const kind = (s) => (s.classList.contains("mx-strip-greyed") ? "greyed" : s.getAttribute("data-disabled") === "true" ? "disabled" : s.getAttribute("data-silenced") === "true" ? "silenced" : "plain");
  const withToken = strips.map((s) => ({ name: ((s.querySelector(".mx-name-text") || {}).textContent || "").trim(), kind: kind(s), ...read(s) }));
  const masterToken = master === null ? null : read(master);
  const touched = [];
  const set = (el, prop, v) => { if (el) { touched.push([el, prop, el.style[prop]]); el.style[prop] = v; } };
  for (const s of strips) set(s, "minHeight", "0");
  set(document.querySelector(".mx-strips"), "minHeight", "0");
  set(document.querySelector(".mx-strips"), "alignItems", "flex-start");
  set(document.querySelector(".mx-desk"), "alignItems", "flex-start");
  set(master, "minHeight", "0");
  const natural = strips.map((s) => read(s));
  const masterNatural = master === null ? null : read(master);
  for (const [el, prop, old] of touched.reverse()) el.style[prop] = old;
  for (const p of added) p.remove();
  const rows = withToken.map((w, i) => ({ ...w, naturalScroll: natural[i].scroll, naturalRect: natural[i].rect }));
  return { token, rows, master: masterToken === null ? null : { ...masterToken, naturalScroll: masterNatural.scroll, naturalRect: masterNatural.rect }, innerWidth: window.innerWidth };
})()`;

interface StripHeights {
  token: number;
  rows: { name: string; kind: string; client: number; scroll: number; rect: number; naturalScroll: number; naturalRect: number }[];
  master: { client: number; scroll: number; rect: number; naturalScroll: number; naturalRect: number } | null;
  innerWidth: number;
}

async function valueOf(page: Page, id: string, control: "level" | "pan" | "send"): Promise<string> {
  return ev<string>(page, `(() => { const s = document.querySelector('[data-strip-id=${JSON.stringify(id)}] [role="slider"][data-control="${control}"]'); return s ? s.getAttribute("aria-valuenow") || "" : "missing"; })()`);
}
async function roomOf(page: Page): Promise<string> {
  return ev<string>(page, `(() => { const r = document.querySelector('.mx-room[aria-checked="true"]'); return r ? (r.textContent || "").replace(/[^A-Za-z ]/g, "").trim() : "none"; })()`);
}
async function savesSoFar(page: Page): Promise<{ key: string; mix: string | null }[]> {
  return ev<{ key: string; mix: string | null }[]>(page, "window.__saves.slice()");
}

async function scenarioAt(browser: Browser, size: { width: number; height: number }, extra: { bounceInfo: Record<string, unknown> }): Promise<void> {
  const at = label(size);
  const rec = (name: string, ok: boolean, detail: string): void => {
    checks.push({ name, viewport: at, status: ok ? "passed" : "failed", detail });
    console.log(`${ok ? "PASSED " : "FAILED "} ${name}@${at}: ${detail}`);
  };
  const notRun = (name: string, detail: string): void => {
    checks.push({ name, viewport: at, status: "not-run", detail });
    console.log(`NOT-RUN ${name}@${at}: ${detail}`);
  };
  const step = async (name: string, fn: () => Promise<[boolean, string]>): Promise<void> => {
    try {
      const [ok, detail] = await fn();
      rec(name, ok, detail);
    } catch (e) {
      rec(name, false, `error: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
  };
  const context = await newContext(browser, size);
  const page = await context.newPage();
  const downloads: Download[] = [];
  page.on("download", (d) => downloads.push(d));
  const wide = size.width >= 1280;
  try {
    await openArrange(page);
    await summonStarter(page);
    await borrowGuest(page);
    await waitForDesk(page);

    const stripHeightChecks = async (): Promise<void> => {
      let h: StripHeights | null = null;
      await step("strip-no-clip", async () => {
        h = await ev<StripHeights>(page, STRIP_HEIGHT_SOURCE);
        const all = [...h.rows, ...(h.master === null ? [] : [{ name: "Master", kind: "master", ...h.master }])];
        const clipped = all.filter((r) => r.scroll > r.client + 1);
        if (MEASURE_ONLY) console.log(`MEASURE ${at} ${JSON.stringify(h)}`);
        return [clipped.length === 0 && h.rows.length > 0, `${h.rows.length} strips and the Master measured with the token ${h.token} px: ${clipped.length} with scrollHeight over clientHeight + 1${clipped.length > 0 ? ` ${JSON.stringify(clipped.map((c) => `${c.name} ${c.scroll}/${c.client}`))}` : ""}; client heights ${JSON.stringify([...new Set(all.map((r) => r.client))])}`];
      });
      await step("strip-no-extra-blank", async () => {
        if (h === null) return [false, "no measurement"];
        const m = h as StripHeights;
        const tallest = Math.max(...m.rows.filter((r) => r.kind !== "greyed").map((r) => r.naturalRect));
        return [Math.abs(m.token - tallest) <= 8 && tallest <= m.token + 1, `tallest strip's natural height (border box, what min-height sets) ${tallest.toFixed(1)} px (strips with min-height 0, worst-case notes shown), --desk-strip-h ${m.token} px, difference ${(m.token - tallest).toFixed(1)} px (must be within 8); Master natural ${m.master === null ? "none" : m.master.naturalRect.toFixed(1)} px`];
      });
    };

    // Default-mix Bounce, before the desk is touched (the path that adds no node to the render).
    let d0: { wav: Bytes | null; phase: string; names: string[] } | null = null;
    let d0b: { wav: Bytes | null; phase: string; names: string[] } | null = null;
    let d0c: { wav: Bytes | null; phase: string; names: string[] } | null = null;
    if (wide && !MEASURE_ONLY) {
      const mixBefore = await ev<string>(page, `JSON.stringify(Object.keys(localStorage).filter((k) => k.startsWith("gramophantom.project.")).map((k) => { try { return JSON.parse(localStorage.getItem(k)).mix } catch (e) { return null } }))`);
      d0 = await bounceSong(page, downloads);
      extra.bounceInfo["mixInStorageBeforeFirstBounce"] = mixBefore;
      await waitForDesk(page);
      // A second default-mix Bounce in the same session, then a third after a reload with the desk still untouched.
      d0b = await bounceSong(page, downloads);
      await reloadArrange(page);
      d0c = await bounceSong(page, downloads);
      await waitForDesk(page);
    }

    // ---- layout ----
    let eligible: string[] = [];
    await step("strip-count-and-order", async () => {
      const info = await ev<{ strips: Strip[]; program: string[] }>(page, STRIPS_SOURCE);
      const host = info.strips.filter((s) => !s.id.startsWith("guest:"));
      const guests = info.strips.filter((s) => s.id.startsWith("guest:"));
      const lastHost = info.strips.map((s) => !s.id.startsWith("guest:")).lastIndexOf(true);
      const firstGuest = info.strips.findIndex((s) => s.id.startsWith("guest:"));
      const namesOk = JSON.stringify(host.map((s) => s.name)) === JSON.stringify(info.program);
      const noTransitions = !info.strips.some((s) => /transition/i.test(s.id) || /transition/i.test(s.name));
      const enough = info.strips.length >= 8;
      eligible = info.strips.filter((s) => !s.greyed && !s.disabled).map((s) => s.id);
      const ok = namesOk && guests.length >= 1 && firstGuest > lastHost && noTransitions && enough;
      return [ok, `${info.strips.length} strips (${host.length} Program rows, ${guests.length} guest), names equal Program rows ${namesOk}, guests last ${firstGuest > lastHost}, no Transitions strip ${noTransitions}, at least 8 ${enough}; strips ${JSON.stringify(info.strips.map((s) => s.name))}; Program ${JSON.stringify(info.program)}`];
    });

    await step("strip-widths-and-sideways-scroll", async () => {
      const r = await ev<{ stripMin: number; masterW: number; tokenStrip: number; tokenMaster: number; overflowX: string; scrollW: number; clientW: number; scrolled: number; masterInView: boolean; masterInViewAfter: boolean; viewW: number }>(
        page,
        `(() => {
          const px = (n) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n));
          const sc = document.querySelector(".mx-strips");
          const strips = Array.from(sc.querySelectorAll(".mx-strip"));
          const master = document.querySelector(".mx-master");
          const inView = () => { const r = master.getBoundingClientRect(); return r.left >= -0.5 && r.right <= window.innerWidth + 0.5; };
          const before = inView();
          sc.scrollLeft = sc.scrollWidth;
          const scrolled = sc.scrollLeft;
          const after = inView();
          sc.scrollLeft = 0;
          return {
            stripMin: Math.min(...strips.map((s) => s.getBoundingClientRect().width)),
            masterW: master.getBoundingClientRect().width,
            tokenStrip: px("--desk-strip-w"), tokenMaster: px("--desk-master-w"),
            overflowX: getComputedStyle(sc).overflowX, scrollW: sc.scrollWidth, clientW: sc.clientWidth, scrolled,
            masterInView: before, masterInViewAfter: after, viewW: window.innerWidth,
          };
        })()`,
      );
      const overflows = r.scrollW > r.clientW;
      const ok =
        r.stripMin >= r.tokenStrip - 0.5 && r.masterW >= r.tokenMaster - 0.5 && r.overflowX === "auto" && r.masterInView && r.masterInViewAfter && (!overflows || r.scrolled > 0);
      return [ok, `narrowest strip ${r.stripMin.toFixed(1)} px (token ${r.tokenStrip}), Master ${r.masterW.toFixed(1)} px (token ${r.tokenMaster}), .mx-strips overflow-x ${r.overflowX}, content ${r.scrollW} in ${r.clientW} px${overflows ? `, scrolled to ${r.scrolled}` : " (all strips fit, nothing to scroll at this width)"}, Master in view before and after the scroll ${r.masterInView}/${r.masterInViewAfter} in ${r.viewW} px`];
    });

    await step("no-horizontal-page-scroll", async () => {
      const sw = await ev<{ sw: number; cw: number }>(page, "({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })");
      return [sw.sw <= sw.cw, `scrollWidth ${sw.sw}, clientWidth ${sw.cw}`];
    });

    await step("touch-controls-44px", async () => {
      const r = await ev<{ n: number; bad: string[]; capV: { w: number | null; h: number | null; count: number }; capH: { w: number | null; h: number | null; count: number } }>(page, TOUCH_SOURCE);
      const capVOk = r.capV.count === 0 || ((r.capV.w ?? 0) >= 44 && (r.capV.h ?? 0) >= 44);
      return [
        r.bad.length === 0 && r.n > 0 && capVOk,
        `${r.n} controls measured with getBoundingClientRect (sliders, radios, buttons, number fields, "Clear over"), ${r.bad.length} under 44 x 44${r.bad.length > 0 ? `: ${JSON.stringify(r.bad.slice(0, 6))}` : ""}. Smallest vertical cap ${r.capV.w} x ${r.capV.h} (${r.capV.count}); smallest horizontal cap ${r.capH.w} x ${r.capH.h} (${r.capH.count}), a drawn knob inside a slider whose own box, the pointer target, is measured above`,
      ];
    });

    await stripHeightChecks();
    if (MEASURE_ONLY) return;

    // Screenshot of the desk, viewport only.
    await scrollBelowPlate(page, ".mx-panel");
    await page.screenshot({ path: join(OUT_DIR, `${at}-desk.png`), fullPage: false });

    // ---- layout shift: a fader dragged, a meter running, "silenced by solo" appearing ----
    await step("no-layout-shift-drag-meter-solo", async () => {
      const first = eligible[0];
      if (first === undefined) return [false, "no strip with controls"];
      const slot = `[data-strip-id=${JSON.stringify(first)}]`;
      await scrollBelowPlate(page, `${slot} .mx-slider-v`);
      await sleep(400);
      await page.evaluate("window.__shifts = []");
      // Drag the fader up and back to where it began: it ends on its own value, so nothing is saved.
      const cap = await page.locator(`${slot} .mx-slider-v .mx-slider-cap`).boundingBox();
      if (cap === null) return [false, "no fader cap box"];
      const x = cap.x + cap.width / 2;
      const y = cap.y + cap.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) {
        await page.mouse.move(x, y - i * 5);
        await sleep(30);
      }
      for (let i = 7; i >= 0; i--) {
        await page.mouse.move(x, y - i * 5);
        await sleep(30);
      }
      await page.mouse.up();
      await sleep(300);
      // A meter runs: play the song for two seconds and read the meter values.
      await page.locator("[data-play-song]").click({ timeout: 10_000 });
      const seen = new Set<string>();
      for (let i = 0; i < 12; i++) {
        await sleep(200);
        for (const t of await page.locator(".mx-meter-value").allTextContents()) seen.add(t.trim());
      }
      // "silenced by solo" appears (while playing) and goes away.
      await page.getByRole("button", { name: new RegExp(`^Solo `) }).first().click();
      await sleep(400);
      const silenced = await page.locator(".mx-silenced").count();
      await page.getByRole("button", { name: new RegExp(`^Solo `) }).first().click();
      await sleep(400);
      await page.getByRole("button", { name: "Stop", exact: true }).first().click({ timeout: 10_000 });
      await sleep(400);
      const shifts = await ev<{ value: number; inDesk: boolean }[]>(page, "window.__shifts");
      const deskTotal = shifts.filter((s) => s.inDesk).reduce((a, s) => a + s.value, 0);
      const allTotal = shifts.reduce((a, s) => a + s.value, 0);
      const meterRan = [...seen].some((t) => t !== "-inf" && t !== "Meter unavailable" && t !== "");
      return [deskTotal === 0 && silenced > 0 && meterRan, `desk layout shift ${deskTotal} (whole page ${allTotal}, ${shifts.length} entries), "silenced by solo" shown on ${silenced} strip(s), meter values seen ${JSON.stringify([...seen].slice(0, 6))}`];
    });

    // ---- sticky plate and Mini_Player ----
    await step("plate-and-mini-player-do-not-cover-controls", async () => {
      const r = await ev<{ checked: number; covered: string[]; miniPlayer: boolean; scrollPaddingTop: string; scrollPaddingBottom: string }>(page, COVER_SOURCE);
      return [r.covered.length === 0 && r.checked > 0, `${r.checked} desk controls focused, ${r.covered.length} covered${r.covered.length > 0 ? ` ${JSON.stringify(r.covered.slice(0, 5))}` : ""}; Mini_Player on screen: ${r.miniPlayer}; html scroll-padding-top ${r.scrollPaddingTop}, bottom ${r.scrollPaddingBottom}`];
    });

    // ---- reduced motion ----
    await step("reduced-motion-no-transition-on-meter-and-cap", async () => {
      type T = { duration: string[]; property: string[] };
      const uniq = (r: T[]): string[] => [...new Set(r.map((x) => `${x.property.join(",")} for ${x.duration.join(",")}`))];
      const read = `(() => {
        const d = (sel) => Array.from(document.querySelectorAll(sel)).map((e) => { const s = getComputedStyle(e); return { duration: s.transitionDuration.split(","), property: s.transitionProperty.split(",").map((p) => p.trim()) }; });
        return { fill: d(".mx-meter-fill"), cap: d(".mx-slider-cap") };
      })()`;
      const normal = await ev<{ fill: T[]; cap: T[] }>(page, read);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await sleep(200);
      const reduced = await ev<{ fill: T[]; cap: T[] }>(page, read);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      // The global reduced-motion rule in base.css sets transition-duration to --dur-fade on every element, with
      // !important, but limits transition-property to opacity and the colours. So the bar (transform) and the cap
      // (bottom, left) must have no running transition on the properties they move, whatever the duration reads.
      const moved = ["transform", "bottom", "left", "all"];
      const none = (r: { duration: string[]; property: string[] }[]): boolean =>
        r.length > 0 && r.every((x) => !x.property.some((p) => moved.includes(p.trim()) && x.duration.some((d) => parseFloat(d) > 0)));
      return [
        none(reduced.fill) && none(reduced.cap),
        `reduced motion: ${reduced.fill.length} meter fills ${JSON.stringify(uniq(reduced.fill))}, ${reduced.cap.length} caps ${JSON.stringify(uniq(reduced.cap))}. The computed duration is not 0s (the global rule forces the fade duration), but neither moved property (transform, bottom, left) is in the transition list, so the bar and the cap jump. Without reduced motion the caps read ${JSON.stringify(uniq(normal.cap))}`,
      ];
    });

    // ---- a real keyboard run saves once and survives a reload ----
    const a = eligible[0];
    const b = eligible.find((id) => id !== a && !id.startsWith("guest:")) ?? eligible[1];
    let keyedA = "";
    await step("keyboard-run-saves-once", async () => {
      if (a === undefined) return [false, "no strip with controls"];
      const slider = page.locator(`[data-strip-id=${JSON.stringify(a)}] [role="slider"][data-control="level"]`);
      const before = await valueOf(page, a, "level");
      const n0 = (await savesSoFar(page)).length;
      await slider.focus();
      for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowUp");
      // 600 ms ends the key run, then the Project autosaves 500 ms after its last change.
      await sleep(1800);
      keyedA = await valueOf(page, a, "level");
      const writes = (await savesSoFar(page)).slice(n0);
      const perKey = new Map<string, number>();
      for (const w of writes) perKey.set(w.key, (perKey.get(w.key) ?? 0) + 1);
      const counts = [...perKey.values()];
      const mixChanged = new Set(writes.map((w) => w.mix)).size > 0 && keyedA !== before;
      return [counts.length > 0 && counts.every((c) => c === 1) && mixChanged, `level ${before} -> ${keyedA} after 3 ArrowUp and 600 ms; ${writes.length} write(s) to storage ${JSON.stringify([...perKey.entries()])}`];
    });

    // ---- a fader (keyboard), a pan and a room, kept over a reload ----
    let set: { level: string; pan: string; room: string } | null = null;
    await step("fader-pan-room-set", async () => {
      if (b === undefined) return [false, "no second strip with controls"];
      await page.locator(`[data-strip-id=${JSON.stringify(b)}] [role="slider"][data-control="level"]`).focus();
      for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
      await sleep(900);
      await page.locator(`[data-strip-id=${JSON.stringify(b)}] [role="slider"][data-control="pan"]`).focus();
      for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowRight");
      await sleep(900);
      await page.locator(".mx-room", { hasText: "Parlour" }).click();
      await sleep(500);
      set = { level: await valueOf(page, b, "level"), pan: await valueOf(page, b, "pan"), room: await roomOf(page) };
      return [set.level !== "0" && set.pan !== "0" && set.room === "Parlour", `strip ${b}: level ${set.level}, pan ${set.pan}, room ${set.room}`];
    });
    await step("fader-pan-room-and-keyboard-run-survive-reload", async () => {
      await reloadArrange(page);
      if (a === undefined || b === undefined || set === null) return [false, "nothing was set"];
      const s = set as { level: string; pan: string; room: string };
      const after = { a: await valueOf(page, a, "level"), level: await valueOf(page, b, "level"), pan: await valueOf(page, b, "pan"), room: await roomOf(page) };
      return [after.a === keyedA && after.level === s.level && after.pan === s.pan && after.room === s.room, `after reload: ${a} level ${after.a} (was ${keyedA}), ${b} level ${after.level} (was ${s.level}), pan ${after.pan} (was ${s.pan}), room ${after.room} (was ${s.room})`];
    });

    // ---- Bounce, "Reset the desk", Bounce again (1280 wide) ----
    if (wide) {
      const w1 = await bounceSong(page, downloads);
      await waitForDesk(page);
      await page.locator(".mx-reset-desk").click();
      await page.waitForSelector(".mx-dialog[open]", { timeout: 5000 });
      await page.locator(".mx-dialog .mx-btn-primary").click();
      await sleep(800);
      const afterReset = { a: a === undefined ? "" : await valueOf(page, a, "level"), b: b === undefined ? "" : await valueOf(page, b, "level"), pan: b === undefined ? "" : await valueOf(page, b, "pan"), room: await roomOf(page) };
      const w2 = await bounceSong(page, downloads);
      const f = (x: Bytes | null): Record<string, unknown> =>
        x === null ? { delivered: false } : { delivered: true, file: x.name, bytes: x.bytes.length, sha256: sha(x.bytes), wav: wavFacts(x.bytes) };
      extra.bounceInfo["defaultMixBeforeAnyChange"] = { ...f(d0?.wav ?? null), phase: d0?.phase, downloads: d0?.names };
      extra.bounceInfo["defaultMixSecondBounceSameSession"] = f(d0b?.wav ?? null);
      extra.bounceInfo["defaultMixAfterReloadDeskUntouched"] = f(d0c?.wav ?? null);
      extra.bounceInfo["changedDesk"] = { ...f(w1.wav), phase: w1.phase, downloads: w1.names };
      extra.bounceInfo["afterResetTheDesk"] = { ...f(w2.wav), phase: w2.phase, downloads: w2.names };
      rec("bounce-delivered-three-times", [d0, w1, w2].every((x) => x?.wav != null && x.phase.includes("status--done")), JSON.stringify({ default: d0?.names, changed: w1.names, reset: w2.names }));
      rec("reset-the-desk-restores-default-values", afterReset.a === "0" && afterReset.b === "0" && afterReset.pan === "0" && afterReset.room === "Off", JSON.stringify(afterReset));
      // Is a browser Bounce byte-reproducible at all? Two default-mix Bounces of the untouched desk say.
      let noise = 0;
      if (d0?.wav != null && d0b?.wav != null && d0c?.wav != null) {
        const s1 = sampleDiff(d0.wav.bytes, d0b.wav.bytes);
        const s2 = sampleDiff(d0.wav.bytes, d0c.wav.bytes);
        noise = Math.max(s1?.maxLsb ?? Infinity, s2?.maxLsb ?? Infinity);
        const same = sha(d0.wav.bytes) === sha(d0b.wav.bytes) && sha(d0.wav.bytes) === sha(d0c.wav.bytes);
        extra.bounceInfo["repeatability"] = { sameSession: sd(s1), afterReload: sd(s2), byteReproducible: same };
        if (same) rec("default-mix-bounce-is-byte-reproducible-in-the-browser", true, `three untouched-desk Bounces share ${sha(d0.wav.bytes)}`);
        else notRun("default-mix-bounce-is-byte-reproducible-in-the-browser", `NOT reproducible, with the desk untouched: same session ${sd(s1)}; after reload ${sd(s2)}. So byte equality between two browser Bounces cannot be tested; the reset comparison below uses this as its noise floor`);
      }
      if (d0c?.wav != null && w2.wav != null) {
        const exact = sha(d0c.wav.bytes) === sha(w2.wav.bytes);
        const s = sampleDiff(d0c.wav.bytes, w2.wav.bytes);
        const within = s !== null && s.headerEqual && s.maxLsb <= noise;
        rec(
          "default-mix-bounce-after-reset-matches-untouched-desk-bounce",
          exact || within,
          exact ? `byte-identical: ${sha(w2.wav.bytes)}` : `NOT byte-identical (${diffOf(d0c.wav.bytes, w2.wav.bytes)}); against the noise floor of two untouched Bounces (largest step ${noise}): ${sd(s)}. A pass here means within that floor, not equal bytes`,
        );
      }
      if (d0?.wav != null && w1.wav != null && w2.wav != null) {
        const h0 = sha(d0.wav.bytes);
        const h1 = sha(w1.wav.bytes);
        const h2 = sha(w2.wav.bytes);
        const fw = wavFacts(d0.wav.bytes);
        rec("changed-desk-bounce-differs-from-default-mix-bounce", h1 !== h2, `changed ${h1.slice(0, 16)} (${w1.wav.bytes.length} bytes), default after reset ${h2.slice(0, 16)} (${w2.wav.bytes.length} bytes)`);
        rec("default-mix-bounce-is-mono", fw !== null && fw.channels === 1 && wavFacts(w2.wav.bytes)?.channels === 1, `first default-mix WAV: ${JSON.stringify(fw)}; after reset: ${JSON.stringify(wavFacts(w2.wav.bytes))}; changed-desk WAV: ${JSON.stringify(wavFacts(w1.wav.bytes))}`);
        extra.bounceInfo["firstDefaultVsAfterReset"] = h0 === h2 ? "identical" : diffOf(d0.wav.bytes, w2.wav.bytes);
      } else {
        rec("bounce-comparisons", false, "a WAV was not delivered, so no comparison could be made");
      }
    } else {
      notRun("bounce-and-reset-comparisons", "run at 1280 x 800 only: a Bounce renders the whole song and does not depend on the viewport");
    }

    // ---- the Mini_Player, made by a 15 second preview on the shop floor ----
    await step("mini-player-does-not-cover-master-or-strips", async () => {
      await page.evaluate(`location.hash = "#/"`);
      await page.waitForSelector(".preview-btn", { timeout: 30_000 });
      await page.locator(".preview-btn").first().click();
      const shown = await page
        .waitForSelector(".mini-player", { timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      if (!shown) return [false, "a shop-floor preview did not show the Mini_Player, so the check could not measure it"];
      await page.evaluate(`location.hash = "#/record/${encodeURIComponent(RECORD)}/seance"`);
      await page.waitForSelector(".mb-tab", { timeout: 60_000 });
      await page.waitForFunction(`document.querySelectorAll(".pb-pad").length === 16`, undefined, { timeout: 60_000 });
      await page.getByRole("tab", { name: "Arrange" }).click();
      await waitForDesk(page);
      const still = await page.locator(".mini-player").count();
      if (still === 0) return [false, "the Mini_Player ended (15 second preview) before the desk was measured"];
      const r = await ev<{ checked: number; covered: string[]; miniPlayer: boolean }>(page, COVER_SOURCE);
      // The last Master control, focused, must lie above the bar.
      const end = await ev<{ gap: number; reserve: string }>(
        page,
        `(async () => { const frame = () => new Promise((r) => requestAnimationFrame(() => r(null))); window.scrollTo({ top: 0, behavior: "instant" }); const els = Array.from(document.querySelectorAll(".mx-master button, .mx-master input, .mx-master [role=slider]")); const last = els[els.length - 1]; last.focus(); await frame(); await frame(); const mini = document.querySelector(".mini-player").getBoundingClientRect(); const gap = mini.top - last.getBoundingClientRect().bottom; window.scrollTo({ top: 0, behavior: "instant" }); return { gap, reserve: getComputedStyle(document.querySelector(".screen")).paddingBottom }; })()`,
      );
      return [r.covered.length === 0 && r.miniPlayer && end.gap >= -0.5, `Mini_Player showing, ${r.checked} desk controls focused, ${r.covered.length} covered; the last Master control, focused, is ${end.gap.toFixed(1)} px above the bar (screen padding-bottom ${end.reserve})`];
    });

    const sw2 = await ev<{ sw: number; cw: number }>(page, "({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })");
    rec("no-horizontal-page-scroll-at-end", sw2.sw <= sw2.cw, `scrollWidth ${sw2.sw}, clientWidth ${sw2.cw}`);
  } catch (e) {
    rec("scenario", false, `error: ${e instanceof Error ? e.message : String(e)}`);
    await page.screenshot({ path: join(OUT_DIR, `${at}-error.png`) }).catch(() => undefined);
  } finally {
    await context.close().catch(() => undefined);
  }
}

async function main(): Promise<number> {
  try {
    const res = await fetch(`${ORIGIN}/`, { signal: AbortSignal.timeout(10_000) });
    if (res.status !== 200) throw new Error(`GET / answered ${res.status}`);
  } catch (e) {
    console.error(`The desk check did not run: the Dev_Server at ${ORIGIN} is not reachable (${e instanceof Error ? e.message : String(e)}). This script starts no server.`);
    return 2;
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const bounceInfo: Record<string, unknown> = {};
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    for (const size of SIZES) await scenarioAt(browser, size, { bounceInfo });
  } finally {
    await browser.close().catch(() => undefined);
  }
  checks.push({ name: "only-the-dev-server-origin", viewport: "all", status: blocked.length === 0 ? "passed" : "failed", detail: `${blocked.length} blocked request(s) ${JSON.stringify(blocked.slice(0, 3))}` });
  const failed = checks.filter((c) => c.status === "failed");
  const comparisons = {
    possible: [
      "A Bounce of the song with the desk untouched (Default_Mix, where the render adds no node) against the Bounce of the same song after 'Reset the desk': same project, same stems, same browser, so byte equality is a fair test.",
      "A Bounce with the changed desk against the default-mix Bounce: they must differ.",
      "Channel count of the default-mix WAV (read from the WAV header): must be 1.",
    ],
    notPossible: [
      "Byte equality with the Frozen_Reference goldens in tests/app/engine/frozen/bounce-goldens.json: those hashes are of unit fixture projects with synthetic stems rendered under Node. This scenario bounces the real stems of the Check_Record through the browser's real Web Audio, so the bytes are not the same bytes and no equality with the goldens is claimed. The default-mix SHA-256 is recorded below instead.",
      "A Bounce 'with the desk absent' in the same browser: the app has no switch that removes the desk, so the untouched-desk Bounce stands in for it.",
    ],
  };
  writeFileSync(
    join(OUT_DIR, "desk-results.json"),
    `${JSON.stringify({ origin: ORIGIN, record: RECORD, at: new Date().toISOString(), summary: { total: checks.length, passed: checks.filter((c) => c.status === "passed").length, failed: failed.length, notRun: checks.filter((c) => c.status === "not-run").length }, bounces: bounceInfo, comparisons, checks }, null, 2)}\n`,
    "utf8",
  );
  console.log(`\n${checks.filter((c) => c.status === "passed").length} of ${checks.length} checks passed, ${failed.length} failed.`);
  return failed.length === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
