import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Strings that must never appear in any built file. */
export const FORBIDDEN_MARKERS: readonly string[] = [
  "__GRAMOPHANTOM_DEV_ONLY__",
  "__GRAMOPHANTOM_SPIKE__",
  "Click to sound",
  "Development preview: raise placeholder spirits",
];

/**
 * Strings that identify the lazy séance-table modules in a minified chunk.
 * Tone: its package URL and its base class survive minification. Stretcher: the processor name
 * "signalsmith-stretch" (the table chunk only holds the capitalised file name). Table: the
 * marker exported by src/app/engine/table.ts.
 */
export const TONE_MARKERS: readonly string[] = ["Tonejs/Tone.js", "ToneAudioNode"];
export const STRETCHER_MARKERS: readonly string[] = ["signalsmith-stretch"];
export const TABLE_MARKERS: readonly string[] = ["__GRAMOPHANTOM_TABLE_CHUNK__"];

export interface Leak {
  file: string;
  marker: string;
}

/** Returns one entry for every (file, marker) pair where the file's text contains the marker. */
export function findLeaks(files: Readonly<Record<string, string>>, markers: readonly string[]): Leak[] {
  const leaks: Leak[] = [];
  for (const [file, text] of Object.entries(files)) {
    for (const marker of markers) {
      if (text.includes(marker)) leaks.push({ file, marker });
    }
  }
  return leaks;
}

/** Names of the chunks a chunk imports statically (`import"./x.js"`, `from"./x.js"`); dynamic `import(...)` is ignored. */
export function staticImports(chunkName: string, text: string): string[] {
  const out = new Set<string>();
  const re = /(?:\bfrom|\bimport)\s*(["'`])(\.{1,2}\/[^"'`]+\.js)\1/g;
  for (const m of text.matchAll(re)) {
    const spec = m[2] as string;
    out.add(posix.normalize(posix.join(posix.dirname(chunkName), spec)));
  }
  return [...out];
}

/** The entry chunk and everything reachable from it by static imports. */
export function eagerChunks(entry: string, files: Readonly<Record<string, string>>): string[] {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const name = queue.pop() as string;
    if (seen.has(name)) continue;
    seen.add(name);
    const text = files[name];
    if (text === undefined) continue;
    for (const dep of staticImports(name, text)) queue.push(dep);
  }
  return [...seen];
}

/** Scripts and modulepreload links in index.html, as paths relative to the asset root. */
export function entriesFromHtml(html: string): string[] {
  const out = new Set<string>();
  const re = /<(?:script|link)\b[^>]*?(?:src|href)="\/?([^"]+\.js)"[^>]*>/g;
  for (const m of html.matchAll(re)) out.add(m[1] as string);
  return [...out];
}

function listJs(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJs(full, base));
    else if (entry.name.endsWith(".js")) out.push(full.slice(base.length + 1).split("\\").join("/"));
  }
  return out;
}

function main(): void {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const assets = join(root, ".cloudflare", "output", "v1", "workers", "default", "assets");
  const htmlPath = join(assets, "index.html");
  if (!existsSync(htmlPath)) {
    console.error(`check:bundle: ${htmlPath} not found. Run "npm run build" first.`);
    process.exit(1);
  }
  const files: Record<string, string> = {};
  for (const name of listJs(assets)) files[name] = readFileSync(join(assets, name), "utf8");
  const entries = entriesFromHtml(readFileSync(htmlPath, "utf8"));
  if (entries.length === 0 || Object.keys(files).length === 0) {
    console.error("check:bundle: no entry script or no JS files found in the build output.");
    process.exit(1);
  }

  const failures: string[] = [];

  for (const leak of findLeaks(files, FORBIDDEN_MARKERS)) {
    failures.push(`forbidden string "${leak.marker}" in ${leak.file}`);
  }

  const holders = (markers: readonly string[]): string[] => [...new Set(findLeaks(files, markers).map((l) => l.file))];
  const tone = holders(TONE_MARKERS);
  const stretcher = holders(STRETCHER_MARKERS);
  const table = holders(TABLE_MARKERS);
  console.log(`Tone is in:      ${tone.join(", ") || "(no chunk)"}`);
  console.log(`Stretcher is in: ${stretcher.join(", ") || "(no chunk)"}`);
  console.log(`Table marker in: ${table.join(", ") || "(no chunk)"}`);

  if (tone.length === 0) failures.push("no chunk holds Tone: the markers may be stale, or Tone was dropped");
  if (stretcher.length === 0) failures.push("no chunk holds the stretcher: the markers may be stale");
  if (table.length === 0) failures.push("no chunk holds the table marker");

  const eager = new Set(entries.flatMap((entry) => eagerChunks(entry, files)));
  console.log(`Eager chunks (entry plus static imports): ${[...eager].join(", ")}`);
  for (const file of eager) {
    for (const leak of findLeaks({ [file]: files[file] ?? "" }, [...TONE_MARKERS, ...STRETCHER_MARKERS, ...TABLE_MARKERS])) {
      failures.push(`eager chunk ${file} contains lazy-only marker "${leak.marker}"`);
    }
  }

  if (failures.length === 0) {
    console.log("check:bundle: ok. No dev-only strings, and Tone and the stretcher load only on demand.");
    return;
  }
  for (const f of failures) console.error(`check:bundle: ${f}`);
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
