import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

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
/** guest-spirits R8.7: the Guest_Picker is its own lazy chunk, never part of the entry. */
export const GUEST_MARKERS: readonly string[] = ["__GRAMOPHANTOM_GUEST_CHUNK__"];
/** mixing-desk R15: the Mix panel (MixPanel.tsx) belongs to the Seance chunk, never the entry. */
export const DESK_MARKERS: readonly string[] = ["__GRAMOPHANTOM_DESK_CHUNK__"];

/** first-load R4.5: the route chunks. Each screen other than the shop floor carries one, and none may be eager. */
export const ROUTE_MARKERS: readonly string[] = [
  "__GRAMOPHANTOM_TURNTABLE_CHUNK__",
  "__GRAMOPHANTOM_SEANCE_CHUNK__",
  "__GRAMOPHANTOM_EXPORT_CHUNK__",
  "__GRAMOPHANTOM_SONGPAGE_CHUNK__",
];

/**
 * first-load R4.2, R4.3: the largest gzip size, in bytes, allowed for the entry chunk's own file.
 * Set from the measured entry after the route split, 84,665 bytes (see .kiro/specs/first-load/notes.md), plus about
 * 10 percent (93,132), rounded up to a whole KiB: 91 KiB.
 */
export const ENTRY_GZIP_BUDGET = 91 * 1024;

export interface ChunkSize {
  file: string;
  raw: number;
  gzip: number;
  entry: boolean;
}

/** Raw and gzip size of every chunk, sorted by file name. Gzip is zlib's default level, so every machine agrees (R4.4). */
export function chunkSizes(files: Readonly<Record<string, string>>, entries: readonly string[]): ChunkSize[] {
  const entrySet = new Set(entries);
  return Object.keys(files)
    .sort()
    .map((file) => {
      const bytes = Buffer.from(files[file] ?? "", "utf8");
      return { file, raw: bytes.length, gzip: gzipSync(bytes).length, entry: entrySet.has(file) };
    });
}

/** Gzip bytes of the entry chunk: the entry file plus every chunk it imports statically (the chunks marked entry). */
export function entryGzip(sizes: readonly ChunkSize[]): number {
  return sizes.reduce((n, s) => (s.entry ? n + s.gzip : n), 0);
}

/** A failure when the entry chunk's gzip size is over the budget; none otherwise. */
export function budgetFailures(sizes: readonly ChunkSize[], budget: number): string[] {
  const total = entryGzip(sizes);
  if (total <= budget) return [];
  const files = sizes.filter((s) => s.entry).map((s) => s.file);
  return [`entry chunk (${files.join(", ")}) is ${total} bytes gzip, over the budget of ${budget} bytes`];
}

/** One line per chunk: file, raw bytes, gzip bytes, and "entry" for the entry chunk. */
export function formatSizes(sizes: readonly ChunkSize[]): string[] {
  const width = Math.max(4, ...sizes.map((s) => s.file.length));
  return sizes.map(
    (s) => `${s.file.padEnd(width)}  ${String(s.raw).padStart(9)} B raw  ${String(s.gzip).padStart(8)} B gzip${s.entry ? "  entry" : ""}`,
  );
}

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

/**
 * The ear-review tool (scripts/review.ts) must never reach the Worker or the site. It carries a
 * unique marker, and writes the decisions format string; neither may appear in any built file.
 */
export const REVIEW_MARKER = "__GRAMOPHANTOM_REVIEW_TOOL__";
export const REVIEW_MARKERS: readonly string[] = [REVIEW_MARKER, "gramophantom-decisions/1", "scripts/review"];

/** Every file under `dir`, as a path relative to `dir` with forward slashes. */
export function listAllFiles(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listAllFiles(full, base));
    else out.push(full.slice(base.length + 1).split("\\").join("/"));
  }
  return out;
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
  const guest = holders(GUEST_MARKERS);
  console.log(`Guest marker in: ${guest.join(", ") || "(no chunk)"}`);
  if (guest.length === 0) failures.push("no chunk holds the guest picker marker");
  const desk = holders(DESK_MARKERS);
  console.log(`Desk marker in:  ${desk.join(", ") || "(no chunk)"}`);
  if (desk.length === 0) failures.push("no chunk holds the desk marker: it may have been tree-shaken, so the leak check would prove nothing");

  if (tone.length === 0) failures.push("no chunk holds Tone: the markers may be stale, or Tone was dropped");
  if (stretcher.length === 0) failures.push("no chunk holds the stretcher: the markers may be stale");
  if (table.length === 0) failures.push("no chunk holds the table marker");

  // The review tool: not in any built file (Worker bundle, assets, config), not imported by any source file.
  const reviewSource = join(root, "scripts", "review.ts");
  if (!existsSync(reviewSource) || !readFileSync(reviewSource, "utf8").includes(REVIEW_MARKER)) {
    failures.push("scripts/review.ts is missing or lost its marker, so the review-tool check proves nothing");
  }
  const built = join(root, ".cloudflare", "output", "v1");
  const builtFiles: Record<string, string> = {};
  for (const name of existsSync(built) ? listAllFiles(built) : []) builtFiles[name] = readFileSync(join(built, name), "latin1");
  for (const leak of findLeaks(builtFiles, REVIEW_MARKERS)) failures.push(`review tool string "${leak.marker}" in built file ${leak.file}`);
  console.log(`Review tool: checked ${Object.keys(builtFiles).length} built file(s) for ${REVIEW_MARKERS.length} markers.`);
  const sources: Record<string, string> = {};
  for (const name of existsSync(join(root, "src")) ? listAllFiles(join(root, "src")) : []) {
    if (/\.(tsx?|css|html)$/.test(name)) sources[`src/${name}`] = readFileSync(join(root, "src", name), "utf8");
  }
  for (const name of ["cloudflare.config.ts", "vite.config.ts", "index.html"]) {
    if (existsSync(join(root, name))) sources[name] = readFileSync(join(root, name), "utf8");
  }
  for (const leak of findLeaks(sources, ["scripts/review", REVIEW_MARKER])) failures.push(`${leak.file} refers to the review tool ("${leak.marker}")`);
  console.log(`Review tool: checked ${Object.keys(sources).length} source file(s) for imports of it.`);

  const eager = new Set(entries.flatMap((entry) => eagerChunks(entry, files)));
  console.log(`Eager chunks (entry plus static imports): ${[...eager].join(", ")}`);
  for (const file of eager) {
    for (const leak of findLeaks({ [file]: files[file] ?? "" }, [...TONE_MARKERS, ...STRETCHER_MARKERS, ...TABLE_MARKERS, ...GUEST_MARKERS, ...DESK_MARKERS])) {
      failures.push(`eager chunk ${file} contains lazy-only marker "${leak.marker}"`);
    }
  }

  // first-load R4: every chunk's size, the route chunks kept out of the entry, and the entry budget.
  const sizes = chunkSizes(files, [...eager]);
  console.log("JS chunks (raw and gzip bytes):");
  for (const line of formatSizes(sizes)) console.log(`  ${line}`);
  console.log(`Entry chunk: ${entryGzip(sizes)} bytes gzip; budget ${ENTRY_GZIP_BUDGET} bytes.`);
  failures.push(...budgetFailures(sizes, ENTRY_GZIP_BUDGET));
  for (const marker of ROUTE_MARKERS) {
    const holders = findLeaks(files, [marker]).map((l) => l.file);
    console.log(`Route marker ${marker} in: ${holders.join(", ") || "(no chunk)"}`);
    if (holders.length === 0) failures.push(`no chunk holds the route marker "${marker}"`);
    for (const file of holders) if (eager.has(file)) failures.push(`eager chunk ${file} contains route marker "${marker}"`);
  }

  if (failures.length === 0) {
    console.log("check:bundle: ok. No dev-only strings, Tone and the stretcher load only on demand, the route chunks are lazy, and the entry is within its budget.");
    return;
  }
  for (const f of failures) console.error(`check:bundle: ${f}`);
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
