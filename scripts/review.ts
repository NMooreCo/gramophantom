// The ear-review tool: `npm run review`. A local web page where the owner listens to every stem,
// switches between the stem and the original at the same position, and approves or rejects it.
//
//   npm run review            (http://127.0.0.1:5199)
//   npm run review -- --port 5300
//
// Rules this script keeps:
//   - It listens on 127.0.0.1 only, never on another address, and answers only requests whose Host
//     header names that address (so a web page on another origin cannot talk to it).
//   - It is a script, run with tsx. Nothing in src/ imports it, it is not in the Worker bundle or
//     the site, and `npm run check:bundle` proves that.
//   - It reads pipeline/work/<side>/state.json, versions.json and the MP3 files, the catalog file for
//     titles and content ratings, and writes one file: pipeline/review/decisions.json, atomically.
//   - Sides rated "serious" are not listed. Ratings are only read, never changed.
//   - It never publishes. `python -m pipeline.publish --require-review` reads the decisions.
//
// __GRAMOPHANTOM_REVIEW_TOOL__

import { createReadStream } from "node:fs";
import { open, readFile, readdir, rename, stat, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REVIEW_MARKER = "__GRAMOPHANTOM_REVIEW_TOOL__";
export const REVIEW_HOST = "127.0.0.1";
export const DEFAULT_PORT = 5199;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DECISIONS_FORMAT = "gramophantom-decisions/1";
const VERSIONS = ["raw", "restored"] as const;
export type Version = (typeof VERSIONS)[number];
const SIDE_ID = /^[a-z0-9][a-z0-9-]{0,99}$/;
const STEM_KIND = /^(voice|band|clean|dust|instrument-[a-z0-9-]{1,40})$/;
const MAX_BODY = 64 * 1024;
const MAX_NOTE = 2000;

export interface ReviewConfig {
  /** The `pipeline/` folder. */
  pipelineRoot: string;
  /** `data/catalog/launch-catalog.json`, read for titles and content ratings. */
  catalogPath: string;
  /** The page served at `/`. */
  pagePath: string;
}

export function defaultConfig(): ReviewConfig {
  return {
    pipelineRoot: join(ROOT, "pipeline"),
    catalogPath: join(ROOT, "data", "catalog", "launch-catalog.json"),
    pagePath: join(ROOT, "scripts", "review", "page.html"),
  };
}

export interface StoredDecision {
  side: string;
  stem: string;
  decision: "approve" | "reject";
  version: Version;
  note: string;
  at: string;
}

export interface StemView {
  kind: string;
  status: string;
  reasons: string[];
  quality: Record<string, unknown>;
  gainDb: number | null;
  wavPeakDbfs: number | null;
  mp3PeakDbfs: number | null;
  versions: Version[];
  decision: StoredDecision | null;
}

export interface SideView {
  id: string;
  title: string;
  performers: string;
  rating: string;
  hasReference: boolean;
  stems: StemView[];
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

async function exists(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

async function readJson(p: string): Promise<unknown> {
  try {
    return JSON.parse((await readFile(p, "utf8")).replace(/^\uFEFF/, ""));
  } catch {
    return undefined;
  }
}

// ---- decisions file ----

export class DecisionsFileInvalid extends Error {}

export function decisionsPath(cfg: ReviewConfig): string {
  return join(cfg.pipelineRoot, "review", "decisions.json");
}

/** Reads the decisions file. Missing is empty. A damaged file throws, and is never overwritten. */
export async function readDecisions(cfg: ReviewConfig): Promise<Map<string, StoredDecision>> {
  const out = new Map<string, StoredDecision>();
  let text: string;
  try {
    text = await readFile(decisionsPath(cfg), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return out;
    throw new DecisionsFileInvalid("cannot read decisions.json");
  }
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new DecisionsFileInvalid("decisions.json is not JSON");
  }
  if (!isObj(doc) || doc.format !== DECISIONS_FORMAT || !Array.isArray(doc.decisions)) {
    throw new DecisionsFileInvalid("decisions.json has the wrong format");
  }
  for (const item of doc.decisions) {
    if (!isObj(item)) throw new DecisionsFileInvalid("bad entry");
    const { side, stem, decision } = item;
    const version = item.version ?? "raw";
    const note = item.note ?? "";
    const at = item.at ?? "";
    if (typeof side !== "string" || typeof stem !== "string") throw new DecisionsFileInvalid("bad entry");
    if (decision !== "approve" && decision !== "reject") throw new DecisionsFileInvalid("bad entry");
    if (!(VERSIONS as readonly unknown[]).includes(version) || typeof note !== "string" || typeof at !== "string") {
      throw new DecisionsFileInvalid("bad entry");
    }
    out.set(`${side}\n${stem}`, { side, stem, decision, version: version as Version, note, at });
  }
  return out;
}

/** Writes the whole file atomically: a temp name in the same folder, flushed, then renamed over the final name. */
export async function writeDecisions(cfg: ReviewConfig, decisions: Iterable<StoredDecision>): Promise<void> {
  const rows = [...decisions].sort((a, b) => (a.side + "\n" + a.stem).localeCompare(b.side + "\n" + b.stem));
  const body = `${JSON.stringify({ format: DECISIONS_FORMAT, decisions: rows }, null, 2)}\n`;
  const final = decisionsPath(cfg);
  const tmp = `${final}.tmp-${process.pid}`;
  const handle = await open(tmp, "w");
  try {
    await handle.writeFile(body, "utf8");
    await handle.sync();
  } catch (e) {
    await handle.close();
    await unlink(tmp).catch(() => undefined);
    throw e;
  }
  await handle.close();
  try {
    await rename(tmp, final);
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw e;
  }
}

// One write at a time, so two quick clicks cannot lose each other's decision.
let writeChain: Promise<unknown> = Promise.resolve();
function serialised<T>(job: () => Promise<T>): Promise<T> {
  const next = writeChain.then(job, job);
  writeChain = next.catch(() => undefined);
  return next;
}

// ---- reading the pipeline ----

interface CatalogInfo {
  title: string;
  performers: string;
  rating: string;
}

async function readCatalog(cfg: ReviewConfig): Promise<Map<string, CatalogInfo>> {
  const out = new Map<string, CatalogInfo>();
  const doc = await readJson(cfg.catalogPath);
  if (!isObj(doc) || !Array.isArray(doc.discs)) return out;
  for (const disc of doc.discs) {
    if (!isObj(disc) || !Array.isArray(disc.sides)) continue;
    for (const s of disc.sides) {
      if (!isObj(s) || typeof s.id !== "string") continue;
      const content = isObj(s.content) ? s.content : {};
      out.set(s.id, {
        title: typeof s.title === "string" ? s.title : s.id,
        performers: typeof s.performers === "string" ? s.performers : "",
        rating: typeof content.rating === "string" ? content.rating : "pending",
      });
    }
  }
  return out;
}

const ORDER = (kind: string): string => (kind === "voice" ? "0" : kind === "band" ? "1" : kind.startsWith("instrument-") ? `2${kind}` : kind === "clean" ? "3" : "4");

export async function listSides(cfg: ReviewConfig): Promise<{ sides: SideView[]; decisionsOk: boolean }> {
  const workDir = join(cfg.pipelineRoot, "work");
  let names: string[] = [];
  try {
    names = (await readdir(workDir, { withFileTypes: true })).filter((d) => d.isDirectory() && SIDE_ID.test(d.name)).map((d) => d.name).sort();
  } catch {
    names = [];
  }
  const catalog = await readCatalog(cfg);
  let decisions = new Map<string, StoredDecision>();
  let decisionsOk = true;
  try {
    decisions = await readDecisions(cfg);
  } catch {
    decisionsOk = false;
  }
  const sides: SideView[] = [];
  for (const id of names) {
    const info = catalog.get(id);
    if (info?.rating === "serious") continue; // hidden everywhere
    const state = await readJson(join(workDir, id, "state.json"));
    if (!isObj(state) || !isObj(state.stems)) continue;
    const recorded = await readJson(join(workDir, id, "versions.json"));
    const recordedStems = isObj(recorded) && isObj(recorded.stems) ? recorded.stems : {};
    const stems: StemView[] = [];
    for (const [kind, raw] of Object.entries(state.stems)) {
      if (!STEM_KIND.test(kind) || !isObj(raw)) continue;
      const found: Version[] = [];
      if ((await exists(join(workDir, id, `${kind}.mp3`))) && (await exists(join(workDir, id, `${kind}.wav`)))) found.push("raw");
      const rec = isObj(recordedStems[kind]) ? (recordedStems[kind] as Obj) : {};
      if (isObj(rec.restored) && (await exists(join(workDir, id, "versions", "restored", `${kind}.mp3`)))) found.push("restored");
      const settings = isObj(raw.settings) ? raw.settings : {};
      stems.push({
        kind,
        status: typeof raw.status === "string" ? raw.status : "unknown",
        reasons: Array.isArray(raw.reasons) ? raw.reasons.filter((r): r is string => typeof r === "string") : [],
        quality: isObj(raw.quality) ? raw.quality : {},
        gainDb: num(settings.masterGainDb),
        wavPeakDbfs: num(settings.wavPeakDbfs),
        mp3PeakDbfs: num(settings.mp3PeakDbfs),
        versions: found,
        decision: decisions.get(`${id}\n${kind}`) ?? null,
      });
    }
    stems.sort((a, b) => ORDER(a.kind).localeCompare(ORDER(b.kind)));
    sides.push({
      id,
      title: info?.title ?? id,
      performers: info?.performers ?? "",
      rating: info?.rating ?? "pending",
      hasReference: await exists(join(workDir, id, "reference.mp3")),
      stems,
    });
  }
  return { sides, decisionsOk };
}

// ---- HTTP ----

function send(res: ServerResponse, status: number, body: string, type = "application/json; charset=utf-8"): void {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(body);
}
const fail = (res: ServerResponse, status: number, message: string): void => send(res, status, JSON.stringify({ error: message }));

/** Only requests that name this address are answered; anything else may be a page on another origin. */
export function hostAllowed(host: string | undefined, port: number): boolean {
  return host === `${REVIEW_HOST}:${port}` || host === `localhost:${port}`;
}

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = c as Buffer;
    size += b.length;
    if (size > MAX_BODY) return null;
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function serveAudio(req: IncomingMessage, res: ServerResponse, file: string): Promise<void> {
  let size: number;
  try {
    size = (await stat(file)).size;
  } catch {
    fail(res, 404, "no such file");
    return;
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (range) {
    if (range[1] !== "") start = Number(range[1]);
    if (range[2] !== "") end = Math.min(end, Number(range[2]));
    if (range[1] === "" && range[2] !== "") {
      start = Math.max(0, size - Number(range[2]));
      end = size - 1;
    }
    if (!(start <= end) || start >= size) {
      res.writeHead(416, { "content-range": `bytes */${size}` });
      res.end();
      return;
    }
    status = 206;
  }
  const headers: Record<string, string | number> = {
    "content-type": "audio/mpeg",
    "accept-ranges": "bytes",
    "content-length": end - start + 1,
    "cache-control": "no-store",
  };
  if (status === 206) headers["content-range"] = `bytes ${start}-${end}/${size}`;
  res.writeHead(status, headers);
  createReadStream(file, { start, end }).pipe(res);
}

async function handleDecision(cfg: ReviewConfig, req: IncomingMessage, res: ServerResponse, port: number): Promise<void> {
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== `http://${REVIEW_HOST}:${port}` && origin !== `http://localhost:${port}`) {
    fail(res, 403, "wrong origin");
    return;
  }
  if (!(req.headers["content-type"] ?? "").startsWith("application/json")) {
    fail(res, 415, "send JSON");
    return;
  }
  const text = await readBody(req);
  let body: unknown;
  try {
    body = text === null ? null : JSON.parse(text);
  } catch {
    body = null;
  }
  if (!isObj(body)) {
    fail(res, 400, "bad request body");
    return;
  }
  const { side, stem, decision, version, note } = body;
  if (typeof side !== "string" || !SIDE_ID.test(side) || typeof stem !== "string" || !STEM_KIND.test(stem)) {
    fail(res, 400, "bad side or stem");
    return;
  }
  if (decision !== "approve" && decision !== "reject" && decision !== "clear") {
    fail(res, 400, "decision must be approve, reject or clear");
    return;
  }
  const chosen = version ?? "raw";
  if (!(VERSIONS as readonly unknown[]).includes(chosen)) {
    fail(res, 400, "bad version");
    return;
  }
  const text2 = note === undefined ? "" : note;
  if (typeof text2 !== "string" || text2.length > MAX_NOTE) {
    fail(res, 400, "bad note");
    return;
  }
  const listed = await listSides(cfg);
  const stemView = listed.sides.find((s) => s.id === side)?.stems.find((s) => s.kind === stem);
  if (stemView === undefined) {
    fail(res, 404, "no such stem");
    return;
  }
  if (decision === "approve" && !stemView.versions.includes(chosen as Version)) {
    fail(res, 409, `the ${String(chosen)} version of this stem does not exist`);
    return;
  }
  try {
    const saved = await serialised(async () => {
      const all = await readDecisions(cfg); // a damaged file throws here and is left alone
      const key = `${side}\n${stem}`;
      let entry: StoredDecision | null = null;
      if (decision === "clear") all.delete(key);
      else {
        entry = { side, stem, decision, version: chosen as Version, note: text2, at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z") };
        all.set(key, entry);
      }
      await writeDecisions(cfg, all.values());
      return entry;
    });
    send(res, 200, JSON.stringify({ saved }));
  } catch (e) {
    fail(res, e instanceof DecisionsFileInvalid ? 409 : 500, e instanceof DecisionsFileInvalid ? e.message : "could not write decisions.json");
  }
}

export function createReviewServer(cfg: ReviewConfig, getPort: () => number): Server {
  return createServer((req, res) => {
    void (async () => {
      try {
        const port = getPort();
        if (!hostAllowed(req.headers.host, port)) {
          fail(res, 403, "this tool answers on 127.0.0.1 only");
          return;
        }
        const url = new URL(req.url ?? "/", `http://${REVIEW_HOST}:${port}`);
        const path = url.pathname;
        if (req.method === "GET" && path === "/") {
          send(res, 200, await readFile(cfg.pagePath, "utf8"), "text/html; charset=utf-8");
          return;
        }
        if (req.method === "GET" && path === "/api/sides") {
          send(res, 200, JSON.stringify(await listSides(cfg)));
          return;
        }
        if (req.method === "POST" && path === "/api/decision") {
          await handleDecision(cfg, req, res, port);
          return;
        }
        const audio = /^\/audio\/([a-z0-9-]+)\/(reference|[a-z0-9-]+)\.(raw|restored)\.mp3$/.exec(path);
        if (req.method === "GET" && audio !== null) {
          const [, side, kind, version] = audio as unknown as [string, string, string, Version];
          if (!SIDE_ID.test(side)) {
            fail(res, 404, "no such file");
            return;
          }
          const base = join(cfg.pipelineRoot, "work", side);
          if (kind === "reference") await serveAudio(req, res, join(base, "reference.mp3"));
          else if (STEM_KIND.test(kind)) await serveAudio(req, res, version === "raw" ? join(base, `${kind}.mp3`) : join(base, "versions", "restored", `${kind}.mp3`));
          else fail(res, 404, "no such file");
          return;
        }
        fail(res, 404, "not found");
      } catch {
        if (!res.headersSent) fail(res, 500, "internal error");
        else res.end();
      }
    })();
  });
}

export async function startReviewServer(cfg: ReviewConfig, port: number): Promise<{ server: Server; port: number }> {
  let actual = port;
  const server = createReviewServer(cfg, () => actual);
  await new Promise<void>((ok, bad) => {
    server.once("error", bad);
    server.listen(port, REVIEW_HOST, () => {
      const a = server.address();
      if (a !== null && typeof a === "object") actual = a.port;
      ok();
    });
  });
  return { server, port: actual };
}

function parsePort(argv: string[]): number {
  const i = argv.indexOf("--port");
  if (i === -1) return DEFAULT_PORT;
  const n = Number(argv[i + 1]);
  if (!Number.isInteger(n) || n < 1024 || n > 65535) {
    console.error("review: --port needs a whole number from 1024 to 65535");
    process.exit(1);
  }
  return n;
}

async function main(): Promise<void> {
  const cfg = defaultConfig();
  const { port } = await startReviewServer(cfg, parsePort(process.argv.slice(2)));
  console.log(`Ear review on http://${REVIEW_HOST}:${port}  (this machine only; Ctrl+C to stop)`);
  console.log(`Decisions are written to ${decisionsPath(cfg)}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
