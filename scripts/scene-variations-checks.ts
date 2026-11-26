// scene-variations browser checks and screenshots (task 5.1). Drives the installed Edge through playwright-core
// against the running Dev_Server at http://localhost:5173. Starts no server and aborts every request to another origin.
//
//   npx tsx scripts/scene-variations-checks.ts [--out <folder>]
//
// Output folder: --out, else GRAMOPHANTOM_CHECKS_DIR, else .kiro/specs/scene-variations/checks/scene-variations.
// It receives scene-variations-results.json and one element screenshot of the Variation_Panel per size (never a full
// page). Downloads stay in the browser's own temporary folder (%TEMP%); nothing else is written.
//
// Scenario on the Check_Record, after "Summon a starter":
//   1280 x 800 (full run, in order): write a Variation of a Scene with content; Scene Bounce of the source and of the
//   Variation (peak above 0, not byte-equal); "Another"; Undo; a fresh write and Undo again (the Variation_Undo is
//   single level); then in a fresh page "Vary the repeats" and a Song bounce (not silent).
//   Every size: the Variation_Panel element screenshot, and the first Scene tab's top and left before and after a
//   write (must not move, 0 px).
// Exit code: 0 all checks passed; 1 a check failed; 2 the Dev_Server is not reachable.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext, Download, Page } from "playwright-core";
import { nextVariationName } from "../src/app/audio/variation.ts";
import type { Scene } from "../src/app/audio/sceneModel.ts";

const ORIGIN = "http://localhost:5173";
const RECORD = "columbia-14093-d-down-home-blues";
const SIZES = [
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 360, height: 780 },
] as const;
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;

function outDir(): string {
  const i = process.argv.indexOf("--out");
  const flag = i >= 0 ? process.argv[i + 1] : undefined;
  if (flag !== undefined && flag !== "") return resolve(REPO_ROOT, flag);
  const env = process.env.GRAMOPHANTOM_CHECKS_DIR;
  if (env !== undefined && env !== "") return resolve(REPO_ROOT, env);
  return join(REPO_ROOT, ".kiro", "specs", "scene-variations", "checks", "scene-variations");
}
const OUT_DIR = outDir();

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

interface SongSection {
  sceneIndex: number;
  bars: number;
}
interface Saved {
  scenes: (Record<string, unknown> | null)[];
  song: SongSection[];
}

async function reachable(): Promise<string | null> {
  try {
    const r = await fetch(`${ORIGIN}/`, { signal: AbortSignal.timeout(5000) });
    return r.ok ? null : `HTTP ${r.status}`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function newContext(browser: Browser, size: { width: number; height: number }): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, acceptDownloads: true });
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (url.startsWith(`${ORIGIN}/`) || url === ORIGIN || /^(data|blob|about):/.test(url)) await route.continue();
    else {
      blocked.push(url);
      await route.abort("blockedbyclient");
    }
  });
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

/** Opens the table on the record, lanes settled, then summons a starter in Arrange mode and goes to Play mode. */
async function openWithStarter(page: Page, mode: "play" | "arrange"): Promise<void> {
  await page.goto(`${ORIGIN}/#/record/${encodeURIComponent(RECORD)}/seance`, { waitUntil: "load", timeout: 30_000 });
  await page.waitForSelector(".mb-tab", { timeout: 60_000 });
  await page.waitForFunction(`document.querySelectorAll(".pb-pad").length === 16`, undefined, { timeout: 60_000 });
  await sleep(1500);
  await page.getByRole("tab", { name: "Arrange" }).click();
  await page.waitForSelector(".pg", { timeout: 15_000 });
  await page.locator(".pg").getByRole("button", { name: "Summon a starter" }).click();
  const replace = page.getByRole("button", { name: "Replace", exact: true });
  if (await replace.isVisible().catch(() => false)) await replace.click();
  await page.waitForFunction(`document.querySelectorAll(".pg-colhead").length > 0`, undefined, { timeout: 15_000 });
  await sleep(500);
  if (mode === "play") {
    await page.getByRole("tab", { name: "Play", exact: true }).click();
    await page.waitForSelector(".vp", { timeout: 15_000 });
  }
}

/** The saved Project, read after the 500 ms autosave has run. */
async function saved(page: Page): Promise<Saved> {
  await sleep(1100);
  const raw = (await page.evaluate(`(() => {
    const key = "gramophantom.project." + ${JSON.stringify(RECORD)};
    let text = localStorage.getItem(key);
    if (text === null) {
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith("gramophantom.")) continue;
        try { const o = JSON.parse(localStorage.getItem(k)); if (o && Array.isArray(o.scenes) && o.recordId === ${JSON.stringify(RECORD)}) { text = localStorage.getItem(k); break; } } catch (e) {}
      }
    }
    return text;
  })()`)) as string | null;
  if (raw === null) throw new Error("no saved Project in localStorage");
  const o = JSON.parse(raw) as { scenes: (Record<string, unknown> | null)[]; song: SongSection[] };
  const scenes = [...o.scenes];
  while (scenes.length < 8) scenes.push(null);
  return { scenes, song: o.song };
}

const json = (v: unknown): string => JSON.stringify(v ?? null);

async function selectedIndex(page: Page): Promise<number> {
  return (await page.evaluate(
    `Array.from(document.querySelectorAll(".ss-tab")).findIndex((t) => t.getAttribute("aria-selected") === "true")`,
  )) as number;
}
async function tabEmpty(page: Page, i: number): Promise<boolean> {
  return (await page.locator(`#ss-tab-${LETTERS[i]}`).getAttribute("data-empty")) === "true";
}
/** Document-relative top and left of the first Scene tab, and the viewport ones for the record. */
async function firstTabPosition(page: Page): Promise<{ top: number; left: number; vTop: number; vLeft: number }> {
  return (await page.evaluate(`(() => {
    const r = document.querySelector("#ss-tab-A").getBoundingClientRect();
    return { top: r.top + window.scrollY, left: r.left + window.scrollX, vTop: r.top, vLeft: r.left };
  })()`)) as { top: number; left: number; vTop: number; vLeft: number };
}

interface WavInfo {
  name: string;
  bytes: Buffer;
  peak: number;
}
/** Peak amplitude (0 to 1) of a PCM or float WAV, walking the chunks properly. */
function wavPeak(b: Buffer): number {
  if (b.length < 12 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") return Number.NaN;
  let pos = 12;
  let fmtTag = 0;
  let bits = 0;
  while (pos + 8 <= b.length) {
    const id = b.toString("ascii", pos, pos + 4);
    const size = b.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === "fmt ") {
      fmtTag = b.readUInt16LE(body);
      bits = b.readUInt16LE(body + 14);
      if (fmtTag === 0xfffe) fmtTag = b.readUInt16LE(body + 24);
    } else if (id === "data") {
      const end = Math.min(b.length, body + size);
      let peak = 0;
      if (fmtTag === 1 && bits === 16) {
        for (let i = body; i + 2 <= end; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)) / 32768);
      } else if (fmtTag === 1 && bits === 24) {
        for (let i = body; i + 3 <= end; i += 3) {
          const v = (b[i] as number) | ((b[i + 1] as number) << 8) | ((b[i + 2] as number) << 16);
          peak = Math.max(peak, Math.abs(v & 0x800000 ? v - 0x1000000 : v) / 8388608);
        }
      } else if (fmtTag === 1 && bits === 32) {
        for (let i = body; i + 4 <= end; i += 4) peak = Math.max(peak, Math.abs(b.readInt32LE(i)) / 2147483648);
      } else if (fmtTag === 3 && bits === 32) {
        for (let i = body; i + 4 <= end; i += 4) peak = Math.max(peak, Math.abs(b.readFloatLE(i)));
      } else return Number.NaN;
      return peak;
    }
    pos = body + size + (size % 2);
  }
  return Number.NaN;
}

interface BounceResult {
  wavs: WavInfo[];
  names: string[];
  phase: string;
}
/** Runs a bounce from its button: confirms US use, waits for the end, reads each WAV, closes the dialog. */
async function bounce(page: Page, downloads: Download[], button: () => Promise<void>): Promise<BounceResult> {
  downloads.length = 0;
  await button();
  const yes = page.locator(".confirm-us__yes");
  await yes.waitFor({ state: "visible", timeout: 5000 }).then(() => yes.click(), () => undefined);
  await page.waitForSelector("[class*='bounce-dialog__status--']", { timeout: 300_000 });
  await sleep(800);
  const phase = (await page.evaluate(`document.querySelector("[class*='bounce-dialog__status--']").className`)) as string;
  const names = downloads.map((d) => d.suggestedFilename());
  const wavs: WavInfo[] = [];
  for (const d of downloads) {
    if (!d.suggestedFilename().toLowerCase().endsWith(".wav")) continue;
    const bytes = readFileSync((await d.path()) as string);
    wavs.push({ name: d.suggestedFilename(), bytes, peak: wavPeak(bytes) });
  }
  await page.locator(".bounce-dialog__close").click({ timeout: 10_000 }).catch(() => undefined);
  await sleep(500);
  return { wavs, names, phase };
}

function stepper(page: Page, vp: string): (name: string, fn: () => Promise<[boolean, string]>) => Promise<boolean> {
  return async (name, fn) => {
    let ok = false;
    let detail: string;
    try {
      [ok, detail] = await fn();
    } catch (e) {
      detail = `error: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`;
    }
    checks.push({ name, viewport: vp, status: ok ? "passed" : "failed", detail });
    console.log(`${ok ? "PASSED " : "FAILED "} ${name}@${vp}: ${detail}`);
    void page;
    return ok;
  };
}

/** The Scene with content to vary: "Verse" when the starter made it, else the first slot with parts or drums. */
function sourceIndexOf(s: Saved): number {
  const verse = s.scenes.findIndex((x) => x !== null && x["name"] === "Verse");
  if (verse >= 0) return verse;
  return s.scenes.findIndex((x) => x !== null && Array.isArray(x["parts"]) && (x["parts"] as unknown[]).length > 0);
}

const writeButton = (page: Page) => page.getByRole("button", { name: /^Write a variation of/ });

/** Per size: shift of the first Scene tab across a write, and the Variation_Panel element screenshot. */
async function perSize(browser: Browser, size: { width: number; height: number }): Promise<void> {
  const vp = label(size);
  const step = stepper(undefined as unknown as Page, vp);
  const context = await newContext(browser, size);
  const page = await context.newPage();
  try {
    await openWithStarter(page, "play");
    const before0 = await saved(page);
    const src = sourceIndexOf(before0);
    await page.locator(`#ss-tab-${LETTERS[src]}`).click();
    await sleep(500);
    await step("tab-A-does-not-move-on-write", async () => {
      await scrollBelowPlate(page, ".vp");
      const a = await firstTabPosition(page);
      await writeButton(page).click();
      await sleep(900);
      const b = await firstTabPosition(page);
      const dTop = Math.abs(a.top - b.top);
      const dLeft = Math.abs(a.left - b.left);
      return [
        dTop === 0 && dLeft === 0,
        `first Scene tab (page coordinates) top ${a.top} > ${b.top}, left ${a.left} > ${b.left}; in the viewport ${a.vTop} > ${b.vTop}, ${a.vLeft} > ${b.vLeft}`,
      ];
    });
    await step("panel-screenshot", async () => {
      await scrollBelowPlate(page, ".vp");
      const file = `variation-panel-${vp}.png`;
      await page.locator(".vp").screenshot({ path: join(OUT_DIR, file) });
      const box = await page.locator(".vp").boundingBox();
      return [box !== null && box.width > 0 && box.height > 0, `${file}, element ${box === null ? "missing" : `${Math.round(box.width)} x ${Math.round(box.height)} px`}`];
    });
  } catch (e) {
    checks.push({ name: "open-with-starter", viewport: vp, status: "failed", detail: `error: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}` });
    console.log(`FAILED open-with-starter@${vp}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
  } finally {
    await context.close();
  }
}

/** The full scenario, steps 1 to 5, at 1280 x 800 in Play mode. */
async function fullPlay(browser: Browser, size: { width: number; height: number }): Promise<void> {
  const vp = label(size);
  const step = stepper(undefined as unknown as Page, vp);
  const context = await newContext(browser, size);
  const page = await context.newPage();
  const downloads: Download[] = [];
  page.on("download", (d) => downloads.push(d));
  try {
    await openWithStarter(page, "play");
    const s0 = await saved(page);
    const src = sourceIndexOf(s0);
    const sourceJson = json(s0.scenes[src]);
    const free = s0.scenes.findIndex((x, i) => i !== src && x === null);
    await page.locator(`#ss-tab-${LETTERS[src]}`).click();
    await sleep(500);

    let varIndex = -1;
    let varJson = "";
    let anotherJson = "";

    // 1. Write a Variation: selected in the next free slot, with the expected name.
    await step("1-write-selects-next-free-slot-with-name", async () => {
      const names = s0.scenes.filter((x): x is Record<string, unknown> => x !== null).map((x) => String(x["name"]));
      const expected = nextVariationName(s0.scenes[src] as unknown as Scene, names);
      await writeButton(page).click();
      await sleep(600);
      const sel = await selectedIndex(page);
      const s1 = await saved(page);
      varIndex = sel;
      varJson = json(s1.scenes[sel]);
      const name = String(s1.scenes[sel]?.["name"] ?? "");
      const tabEmptyNow = await tabEmpty(page, sel);
      const sourceSame = json(s1.scenes[src]) === sourceJson;
      return [
        free >= 0 && sel === free && name === expected && !tabEmptyNow && varJson !== sourceJson && sourceSame,
        `source ${LETTERS[src]} "${String(s0.scenes[src]?.["name"])}", selected ${LETTERS[sel] ?? sel} (next free ${LETTERS[free] ?? free}), name "${name}" (expected "${expected}"), tab not empty ${!tabEmptyNow}, differs from source ${varJson !== sourceJson}, source unchanged ${sourceSame}`,
      ];
    });

    // 2. Scene Bounces of the source and of the Variation.
    await step("2-scene-bounces-variation-not-silent-not-equal", async () => {
      const bounceScene = async (index: number): Promise<BounceResult> => {
        await page.locator(`#ss-tab-${LETTERS[index]}`).click();
        await sleep(400);
        return bounce(page, downloads, async () => {
          await page.getByRole("button", { name: "Bounce scene", exact: true }).click({ timeout: 10_000 });
        });
      };
      const a = await bounceScene(src);
      const b = await bounceScene(varIndex);
      await page.locator(`#ss-tab-${LETTERS[varIndex]}`).click();
      await sleep(400);
      const aSums = a.wavs.map((w) => w.bytes.toString("base64"));
      const equal = b.wavs.some((w) => aSums.includes(w.bytes.toString("base64")));
      const peaks = b.wavs.map((w) => w.peak);
      const done = /--done/.test(a.phase) && /--done/.test(b.phase);
      return [
        done && a.wavs.length > 0 && b.wavs.length > 0 && peaks.every((p) => p > 0) && a.wavs.every((w) => w.peak > 0) && !equal,
        `source files ${JSON.stringify(a.wavs.map((w) => `${w.name} peak ${w.peak.toFixed(4)} ${w.bytes.length} B`))}; variation files ${JSON.stringify(b.wavs.map((w) => `${w.name} peak ${w.peak.toFixed(4)} ${w.bytes.length} B`))}; any byte-equal ${equal}; phases ${a.phase} / ${b.phase}`,
      ];
    });

    // 3. Another: the slot changes, the source does not.
    await step("3-another-changes-slot-source-unchanged", async () => {
      await page.getByRole("button", { name: "Another", exact: true }).click();
      await sleep(600);
      const s = await saved(page);
      anotherJson = json(s.scenes[varIndex]);
      const sel = await selectedIndex(page);
      return [
        anotherJson !== varJson && json(s.scenes[src]) === sourceJson && sel === varIndex,
        `slot ${LETTERS[varIndex]} changed ${anotherJson !== varJson}, source ${LETTERS[src]} unchanged ${json(s.scenes[src]) === sourceJson}, still selected ${LETTERS[sel] ?? sel}`,
      ];
    });

    // 4. Undo: back to the previous Variation.
    await step("4-undo-restores-previous-variation", async () => {
      await page.getByRole("button", { name: /^Undo variation/ }).click();
      await sleep(600);
      const s = await saved(page);
      return [json(s.scenes[varIndex]) === varJson && json(s.scenes[src]) === sourceJson, `slot ${LETTERS[varIndex]} equals the first Variation ${json(s.scenes[varIndex]) === varJson}, source unchanged ${json(s.scenes[src]) === sourceJson}`];
    });

    // 5. The Variation_Undo is single level: write afresh, then undo that write; its slot is empty again.
    await step("5-undo-of-a-write-empties-the-slot", async () => {
      const s = await saved(page);
      const next = s.scenes.findIndex((x) => x === null);
      await page.locator(`#ss-tab-${LETTERS[src]}`).click();
      await sleep(400);
      await writeButton(page).click();
      await sleep(600);
      const written = await selectedIndex(page);
      const filled = !(await tabEmpty(page, written));
      await page.getByRole("button", { name: /^Undo variation/ }).click();
      await sleep(600);
      const after = await saved(page);
      const emptyTab = await tabEmpty(page, written);
      const slot = after.scenes[written];
      return [
        written === next && filled && emptyTab && slot === null && json(after.scenes[varIndex]) === varJson,
        `fresh write went to ${LETTERS[written] ?? written} (next free ${LETTERS[next] ?? next}), filled ${filled}, after Undo the tab is empty ${emptyTab}, slot ${json(slot)}, the first Variation in ${LETTERS[varIndex]} untouched ${json(after.scenes[varIndex]) === varJson}`,
      ];
    });
  } catch (e) {
    checks.push({ name: "open-with-starter", viewport: vp, status: "failed", detail: `error: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}` });
    console.log(`FAILED open-with-starter@${vp}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
  } finally {
    await context.close();
  }
}

/** Steps 6 and 7 in a fresh page: "Vary the repeats" on a starter, then the Song bounce. */
async function repeatsAndSong(browser: Browser, size: { width: number; height: number }): Promise<void> {
  const vp = label(size);
  const step = stepper(undefined as unknown as Page, vp);
  const context = await newContext(browser, size);
  const page = await context.newPage();
  const downloads: Download[] = [];
  page.on("download", (d) => downloads.push(d));
  try {
    await openWithStarter(page, "arrange");
    const s0 = await saved(page);
    await step("6-vary-the-repeats-later-repeats-get-own-variation", async () => {
      const seen = new Set<number>();
      const later: number[] = [];
      s0.song.forEach((sec, i) => {
        if (seen.has(sec.sceneIndex)) later.push(i);
        else seen.add(sec.sceneIndex);
      });
      await page.getByRole("button", { name: "Vary the repeats in the song" }).click();
      await sleep(800);
      const s1 = await saved(page);
      let firstsKept = true;
      const used = new Set<number>();
      let own = true;
      const lines: string[] = [];
      for (let i = 0; i < s0.song.length; i++) {
        const a = s0.song[i] as SongSection;
        const b = s1.song[i] as SongSection | undefined;
        if (b === undefined) {
          own = false;
          continue;
        }
        if (later.includes(i)) {
          const slot = s1.scenes[b.sceneIndex];
          const fresh = b.sceneIndex !== a.sceneIndex && s0.scenes[b.sceneIndex] === null && slot !== null && !used.has(b.sceneIndex) && b.bars === a.bars;
          used.add(b.sceneIndex);
          if (!fresh) own = false;
          lines.push(`section ${i + 1}: scene ${LETTERS[a.sceneIndex]} > ${LETTERS[b.sceneIndex] ?? b.sceneIndex} "${String(slot?.["name"] ?? "")}"`);
        } else if (b.sceneIndex !== a.sceneIndex) firstsKept = false;
      }
      const originalsSame = s0.scenes.every((x, i) => x === null || json(s1.scenes[i]) === json(x));
      return [
        later.length > 0 && own && firstsKept && originalsSame,
        `${s0.song.length} sections, ${later.length} later repeats; ${lines.join("; ")}; first occurrences keep their Scene ${firstsKept}; every original Scene unchanged ${originalsSame}`,
      ];
    });

    await step("7-bounce-song-not-silent", async () => {
      const r = await bounce(page, downloads, async () => {
        await page.locator("[data-bounce-song]").click({ timeout: 10_000 });
      });
      const w = r.wavs[0];
      return [
        /--done/.test(r.phase) && w !== undefined && r.wavs.every((x) => x.peak > 0),
        `files ${JSON.stringify(r.wavs.map((x) => `${x.name} peak ${x.peak.toFixed(4)} ${x.bytes.length} B`))}; phase ${r.phase}`,
      ];
    });
  } catch (e) {
    checks.push({ name: "open-with-starter", viewport: vp, status: "failed", detail: `error: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}` });
    console.log(`FAILED open-with-starter@${vp}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
  } finally {
    await context.close();
  }
}

export async function runSceneVariationsChecks(): Promise<number> {
  mkdirSync(OUT_DIR, { recursive: true });
  const unreachable = await reachable();
  if (unreachable !== null) {
    console.error(`The Dev_Server at ${ORIGIN} did not answer within 5 seconds (${unreachable}). Ask the owner to start it.`);
    return 2;
  }
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const wide = SIZES[0];
    await fullPlay(browser, wide);
    await repeatsAndSong(browser, wide);
    for (const size of SIZES) await perSize(browser, size);
  } finally {
    await browser.close();
  }
  const failed = checks.filter((c) => c.status !== "passed");
  writeFileSync(
    join(OUT_DIR, "scene-variations-results.json"),
    JSON.stringify({ record: RECORD, origin: ORIGIN, blockedRequests: blocked.length, checks }, null, 2) + "\n",
  );
  console.log(failed.length === 0 ? "All scene-variations checks passed." : `${failed.length} scene-variations check(s) failed.`);
  return failed.length === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runSceneVariationsChecks().then(
    (code) => process.exit(code),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
