// Look v2 screenshots (shop-redesign "Look v2" tasks). Drives the installed Edge through playwright-core
// against the running Dev_Server at http://localhost:5173 (no browser download, no server started).
//
//   npx tsx scripts/look-v2-shots.ts            all screens, three sizes, three records
//   npx tsx scripts/look-v2-shots.ts floor      only the screens whose name starts with "floor"
//
// It writes .kiro/specs/shop-redesign/checks/look-v2-<screen>-<size>.png and nothing else, and aborts any
// request to another origin.

import { mkdirSync } from "node:fs";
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
