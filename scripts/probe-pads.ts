// Pads probe (shop-redesign task 1.2). Finds out why the chop pads are silent on
// `columbia-14093-d-down-home-blues`. It changes nothing: it reads from the running Dev_Server and
// drives the page like a user would (real mouse clicks).
//
//   npx tsx scripts/probe-pads.ts [--id <record id>] [--lane <kind>] [--start <s> --end <s>]
//
// Hypotheses (design.md, "Pads: root cause investigation"):
//   H1 the slice window is near-silent in the lane chosen   H2 the stretch render returns zeros
//   H3 the stems do not reach the browser                   H4 the pads were never mapped
//   H5 the output chain drops the sound
//
// Rules this script keeps:
//   - The only origin it talks to is http://localhost:5173. Node requests go through node:http to
//     that host and port. Inside the browser, a Fetch interceptor fails any request to another
//     origin and lists it in the report ("blocked").
//   - It starts no server. It launches the installed Edge with a throwaway profile folder and talks
//     to it over the DevTools protocol on a WebSocket whose port Edge writes to DevToolsActivePort,
//     so no HTTP request is made to the debugging port.
//   - It needs the dev-only meter from task 1.1 (window.__gpTable = { engine, padMeter }).
//
// The DevTools helper below (`Cdp`, `launchEdge`) stands in for playwright-core, which task 6.1
// installs. Task 6.1 replaces this helper with playwright-core; the probe steps stay the same.

import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ORIGIN = "http://localhost:5173";
const DEFAULT_ID = "columbia-14093-d-down-home-blues";
/** A slice or lane whose peak is at or below this counts as silent (design: 0.001). */
const SILENT = 0.001;
const HITS = 8;

// ---------------------------------------------------------------------------
// Arguments

interface Args {
  id: string;
  lane: string | null;
  start: number | null;
  end: number | null;
}

function parseArgs(argv: readonly string[]): Args {
  const args: Args = { id: DEFAULT_ID, lane: null, start: null, end: null };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) continue;
    if (flag === "--id") args.id = value;
    else if (flag === "--lane") args.lane = value;
    else if (flag === "--start") args.start = Number(value);
    else if (flag === "--end") args.end = Number(value);
    else continue;
    i++;
  }
  if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(args.id)) throw new Error(`Not a record id: ${args.id}`);
  if ((args.start === null) !== (args.end === null)) throw new Error("Give --start and --end together.");
  if (args.start !== null && (!Number.isFinite(args.start) || !Number.isFinite(args.end ?? NaN))) {
    throw new Error("--start and --end must be numbers.");
  }
  return args;
}

// ---------------------------------------------------------------------------
// Node-side requests to the Dev_Server (localhost:5173 only)

interface HttpResult {
  status: number;
  bytes: number;
  body: Buffer;
}

function get(path: string): Promise<HttpResult> {
  if (!path.startsWith("/") || path.startsWith("//")) return Promise.reject(new Error(`Not a local path: ${path}`));
  return new Promise((resolve, reject) => {
    const req = request({ host: "localhost", port: 5173, path, method: "GET", timeout: 15_000 }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        const body = Buffer.concat(chunks);
        resolve({ status: res.statusCode ?? 0, bytes: body.length, body });
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

// ---------------------------------------------------------------------------
// DevTools helper (stands in for playwright-core until task 6.1)

interface Socket {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onclose: (() => void) | null;
}

interface Pending {
  resolve(v: Record<string, unknown>): void;
  reject(e: Error): void;
}

class Cdp {
  private seq = 0;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners: Array<(method: string, params: Record<string, unknown>, session: string | undefined) => void> = [];

  private constructor(private readonly socket: Socket) {
    socket.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as {
        id?: number;
        method?: string;
        params?: Record<string, unknown>;
        result?: Record<string, unknown>;
        error?: { message: string };
        sessionId?: string;
      };
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        if (p === undefined) return;
        this.pending.delete(msg.id);
        if (msg.error !== undefined) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result ?? {});
      } else if (msg.method !== undefined) {
        for (const l of this.listeners) l(msg.method, msg.params ?? {}, msg.sessionId);
      }
    };
    socket.onclose = () => {
      for (const p of this.pending.values()) p.reject(new Error("DevTools connection closed"));
      this.pending.clear();
    };
  }

  static connect(url: string): Promise<Cdp> {
    const WS = (globalThis as unknown as { WebSocket?: new (u: string) => Socket }).WebSocket;
    if (WS === undefined) return Promise.reject(new Error("This Node has no global WebSocket (Node 22 or later is needed)."));
    return new Promise((resolve, reject) => {
      const socket = new WS(url);
      socket.onopen = () => resolve(new Cdp(socket));
      socket.onerror = () => reject(new Error("Could not connect to Edge over the DevTools protocol."));
    });
  }

  send(method: string, params: Record<string, unknown> = {}, session?: string): Promise<Record<string, unknown>> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params, ...(session === undefined ? {} : { sessionId: session }) }));
    });
  }

  on(listener: (method: string, params: Record<string, unknown>, session: string | undefined) => void): void {
    this.listeners.push(listener);
  }

  close(): void {
    this.socket.close();
  }
}

function findEdge(): string {
  const candidates = [
    process.env["EDGE_PATH"],
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  for (const c of candidates) if (c !== undefined && c !== "" && existsSync(c)) return c;
  throw new Error("Installed Edge not found. Set EDGE_PATH to msedge.exe.");
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Edge {
  cdp: Cdp;
  session: string;
  blocked: string[];
  close(): Promise<void>;
}

async function launchEdge(): Promise<Edge> {
  const profile = mkdtempSync(join(tmpdir(), "gp-probe-"));
  const child: ChildProcess = spawn(
    findEdge(),
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-sync",
      "--disable-extensions",
      "--window-size=1280,900",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const cleanup = (): void => {
    try {
      child.kill();
    } catch {
      /* already gone */
    }
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      /* the folder is temporary; Windows may still hold it */
    }
  };
  try {
    const portFile = join(profile, "DevToolsActivePort");
    let lines: string[] = [];
    for (let i = 0; i < 100 && lines.length < 2; i++) {
      await sleep(200);
      if (existsSync(portFile)) lines = readFileSync(portFile, "utf8").split(/\r?\n/);
    }
    const [port, path] = lines;
    if (port === undefined || path === undefined || path === "") throw new Error("Edge did not report a DevTools port.");
    const cdp = await Cdp.connect(`ws://127.0.0.1:${port}${path}`);
    const created = (await cdp.send("Target.createTarget", { url: "about:blank" })) as { targetId: string };
    const attached = (await cdp.send("Target.attachToTarget", { targetId: created.targetId, flatten: true })) as {
      sessionId: string;
    };
    const session = attached.sessionId;
    const blocked: string[] = [];
    cdp.on((method, params, s) => {
      if (method !== "Fetch.requestPaused" || s !== session) return;
      const requestId = String(params["requestId"]);
      const url = String((params["request"] as { url?: string } | undefined)?.url ?? "");
      const allowed = url.startsWith(`${ORIGIN}/`) || url === ORIGIN || /^(data|blob|about):/.test(url);
      if (allowed) void cdp.send("Fetch.continueRequest", { requestId }, session).catch(() => undefined);
      else {
        blocked.push(url);
        void cdp.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }, session).catch(() => undefined);
      }
    });
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] }, session);
    await cdp.send("Page.enable", {}, session);
    await cdp.send("Runtime.enable", {}, session);
    return {
      cdp,
      session,
      blocked,
      async close() {
        try {
          await cdp.send("Browser.close");
        } catch {
          /* closing ends the socket */
        }
        cdp.close();
        cleanup();
      },
    };
  } catch (e) {
    cleanup();
    throw e;
  }
}

/** Runs an expression in the page and returns its JSON value. Awaits a returned promise. */
async function evaluate<T>(edge: Edge, expression: string): Promise<T> {
  const res = (await edge.cdp.send(
    "Runtime.evaluate",
    { expression, awaitPromise: true, returnByValue: true, userGesture: false },
    edge.session,
  )) as { result?: { value?: T }; exceptionDetails?: { text?: string; exception?: { description?: string } } };
  if (res.exceptionDetails !== undefined) {
    throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? "page error");
  }
  return res.result?.value as T;
}

/** A real mouse click at the centre of the first element matching `selector` (index `nth`). */
async function click(edge: Edge, selector: string, nth = 0): Promise<void> {
  const box = await evaluate<{ x: number; y: number } | null>(
    edge,
    `(() => {
      const el = document.querySelectorAll(${JSON.stringify(selector)})[${nth}];
      if (!el) return null;
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`,
  );
  if (box === null) throw new Error(`No element for ${selector}[${nth}]`);
  const base = { x: box.x, y: box.y, button: "left", clickCount: 1, pointerType: "mouse" };
  await edge.cdp.send("Input.dispatchMouseEvent", { ...base, type: "mouseMoved" }, edge.session);
  await edge.cdp.send("Input.dispatchMouseEvent", { ...base, type: "mousePressed" }, edge.session);
  await edge.cdp.send("Input.dispatchMouseEvent", { ...base, type: "mouseReleased" }, edge.session);
}

// ---------------------------------------------------------------------------
// Page-side code (kept as strings: the CLI tsconfig has no DOM types)

const PAGE_HELPERS = `
const peakOf = (chs) => { let p = 0; for (const ch of chs) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > p) p = a; } return p; };
const r6 = (n) => Math.round(n * 1e6) / 1e6;
const chans = (b) => { const o = []; for (let c = 0; c < b.numberOfChannels; c++) o.push(b.getChannelData(c)); return o; };
`;

const WAIT_FOR_TABLE = `
(async () => {
  const until = Date.now() + 30000;
  while (!window.__gpTable && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  if (!window.__gpTable) return { ready: false };
  await window.__gpTable.engine.whenLoaded();
  return { ready: true, marker: window.__gpTable.marker ?? null };
})()
`;

interface LaneReport {
  kind: string;
  status: string;
  locked: boolean;
  duration: number | null;
  sampleRate: number | null;
  channels: number | null;
  wholeBufferPeak: number | null;
  peakPerSecond: number[];
  loudestStart: number;
}

const LANES = `
(() => {
  ${PAGE_HELPERS}
  const e = window.__gpTable.engine;
  const st = e.getState();
  const bufs = e.getBuffers();
  return st.tracks.map((t) => {
    const b = bufs.get(t.kind);
    if (!b) return { kind: t.kind, status: t.status, locked: t.locked, duration: null, sampleRate: null, channels: null,
      wholeBufferPeak: null, peakPerSecond: [], loudestStart: 0 };
    const chs = chans(b);
    const sr = b.sampleRate;
    const secs = Math.ceil(b.duration);
    const perSecond = [];
    for (let s = 0; s < secs; s++) {
      let p = 0;
      for (const ch of chs) { const to = Math.min(ch.length, (s + 1) * sr); for (let i = s * sr; i < to; i++) { const a = Math.abs(ch[i]); if (a > p) p = a; } }
      perSecond.push(r6(p));
    }
    // Loudest 2 s window by summed 0.1 s block peaks.
    const block = Math.round(sr * 0.1), nb = Math.ceil(chs[0].length / block), bp = [];
    for (let k = 0; k < nb; k++) { let p = 0; for (const ch of chs) { const to = Math.min(ch.length, (k + 1) * block); for (let i = k * block; i < to; i++) { const a = Math.abs(ch[i]); if (a > p) p = a; } } bp.push(p); }
    const w = Math.min(20, nb); let best = 0, bestSum = -1, sum = 0;
    for (let k = 0; k < nb; k++) { sum += bp[k]; if (k >= w) sum -= bp[k - w]; if (k >= w - 1 && sum > bestSum) { bestSum = sum; best = k - w + 1; } }
    return { kind: t.kind, status: t.status, locked: t.locked, duration: r6(b.duration), sampleRate: sr, channels: b.numberOfChannels,
      wholeBufferPeak: r6(peakOf(chs)), peakPerSecond: perSecond, loudestStart: r6(best * 0.1) };
  });
})()
`;

interface PadsBefore {
  padsReady: boolean;
  padsBusy: boolean;
  phrase: unknown;
  ctxState: string | null;
  laneSelect: string | null;
  laneOptions: string[];
  buttons: Array<{ key: string; disabled: boolean }>;
}

const PADS_NOW = `
(async () => {
  const st = window.__gpTable.engine.getState();
  const room = await import("/src/app/engine/room.ts");
  const ctx = room.peek();
  const sel = document.querySelector(".st-phrase-select");
  return {
    padsReady: st.padsReady, padsBusy: st.padsBusy, phrase: st.phrase,
    ctxState: ctx ? ctx.state : null,
    laneSelect: sel ? sel.value : null,
    laneOptions: sel ? Array.from(sel.options).map((o) => o.value) : [],
    buttons: Array.from(document.querySelectorAll(".st-pad")).map((b) => ({ key: b.textContent, disabled: b.disabled })),
  };
})()
`;

type SlicePeaks = number[] | { error: string } | null;

interface SliceReport {
  lane: string;
  window: { name: string; start: number; end: number };
  lockRate: number | null;
  rate1: SlicePeaks;
  atLockRate: SlicePeaks;
}

function slicesExpression(windows: Array<{ lane: string; name: string; start: number; end: number }>, lockRates: Record<string, number | null>): string {
  return `
(async () => {
  ${PAGE_HELPERS}
  const stretcher = await import("/src/app/engine/stretcher.ts");
  const chop = await import("/src/app/audio/chop.ts");
  const bufs = window.__gpTable.engine.getBuffers();
  const windows = ${JSON.stringify(windows)};
  const lockRates = ${JSON.stringify(lockRates)};
  const run = async (b, w, rate) => {
    try {
      const out = await stretcher.renderSliceData({ channels: chans(b), sampleRate: b.sampleRate,
        slices: chop.sliceSelection({ start: w.start, end: w.end }), phraseStart: w.start, phraseEnd: w.end, rate });
      return out.data.map((chs) => r6(peakOf(chs)));
    } catch (err) { return { error: String(err && err.message ? err.message : err) }; }
  };
  const out = [];
  for (const w of windows) {
    const b = bufs.get(w.lane);
    if (!b) { out.push({ lane: w.lane, window: { name: w.name, start: w.start, end: w.end }, lockRate: null, rate1: null, atLockRate: null }); continue; }
    const lr = lockRates[w.lane] ?? null;
    out.push({ lane: w.lane, window: { name: w.name, start: w.start, end: w.end }, lockRate: lr,
      rate1: await run(b, w, 1), atLockRate: lr === null ? null : await run(b, w, lr) });
  }
  return out;
})()
`;
}

const SET_PHRASE = (lane: string, start: number, end: number): string => `
(async () => {
  const setValue = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const sel = document.querySelector(".st-phrase-select");
  if (!sel) return { ok: false, why: "no lane select (no ready lane)" };
  if (sel.value !== ${JSON.stringify(lane)}) {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(sel, ${JSON.stringify(lane)});
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 800));
  }
  // The waveform and its region plugin load after the lane shows; give them a moment.
  const until = Date.now() + 10000;
  while (!document.querySelector(".st-phrase-wave > *") && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 500));
  const [a, b] = document.querySelectorAll(".st-phrase-input");
  if (!a || !b) return { ok: false, why: "no start or end field" };
  setValue(a, ${start});
  setValue(b, ${end});
  await new Promise((r) => setTimeout(r, 200));
  return { ok: true, start: a.value, end: b.value };
})()
`;

const WAIT_PADS = `
(async () => {
  const e = window.__gpTable.engine;
  const t0 = Date.now(), until = t0 + 20000;
  while (Date.now() < until) {
    const s = e.getState();
    if (s.padsReady && !s.padsBusy) return { ready: true, ms: Date.now() - t0, phrase: s.phrase };
    await new Promise((r) => setTimeout(r, 50));
  }
  const s = e.getState();
  return { ready: false, ms: Date.now() - t0, padsReady: s.padsReady, padsBusy: s.padsBusy, phrase: s.phrase };
})()
`;

const AFTER_HIT = (index: number): string => `
(async () => {
  await new Promise((r) => setTimeout(r, 250));
  const m = window.__gpTable.padMeter();
  const room = await import("/src/app/engine/room.ts");
  const ctx = room.peek();
  const btn = document.querySelectorAll(".st-pad")[${index}];
  return { meter: m, ctxState: ctx ? ctx.state : null, flash: btn ? btn.getAttribute("data-flash") : null,
    padState: btn ? btn.getAttribute("data-state") : null, disabled: btn ? btn.disabled : null };
})()
`;

// ---------------------------------------------------------------------------
// Report

interface StemInfo {
  kind: string;
  format: string;
  bytes: number;
  url: string;
  tempoBpm?: number;
}

interface HitReport {
  pad: number;
  key: string;
  plays: number;
  lastIndex: number;
  lastBufferPeak: number;
  lastOutputPeak: number;
  ctxState: string | null;
  dataFlash: string | null;
}

const KEYS = ["A", "S", "D", "F", "J", "K", "L", ";"];

const quiet = (p: SlicePeaks): boolean | null =>
  Array.isArray(p) ? p.every((x) => x <= SILENT) : null;
const loud = (p: SlicePeaks): boolean | null =>
  Array.isArray(p) ? p.some((x) => x > SILENT) : null;

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const report: Record<string, unknown> = { origin: ORIGIN, record: args.id, at: new Date().toISOString() };

  // Reachability. Nothing starts a server here.
  try {
    const root = await get("/");
    if (root.status !== 200) throw new Error(`GET / answered ${root.status}`);
  } catch (e) {
    console.error(`The probe did not run: the Dev_Server at ${ORIGIN} is not reachable (${(e as Error).message}).`);
    return 2;
  }

  // H3: the record detail, and each stem URL against its listed bytes.
  const detailRes = await get(`/api/records/${encodeURIComponent(args.id)}`);
  report["recordDetailStatus"] = detailRes.status;
  if (detailRes.status !== 200) {
    report["note"] = "The record detail did not answer 200, so there is no stem list to probe.";
    console.log(JSON.stringify(report, null, 2));
    return 1;
  }
  const detail = JSON.parse(detailRes.body.toString("utf8")) as { status?: string; stems?: StemInfo[] };
  const stems = detail.stems ?? [];
  report["recordStatus"] = detail.status;
  const stemChecks = [];
  for (const s of stems) {
    let status = 0;
    let got = 0;
    let error: string | null = null;
    try {
      const r = await get(s.url);
      status = r.status;
      got = r.bytes;
    } catch (e) {
      error = (e as Error).message;
    }
    stemChecks.push({
      kind: s.kind,
      format: s.format,
      url: s.url,
      listedBytes: s.bytes,
      status,
      receivedBytes: got,
      bytesMatch: status === 200 && got === s.bytes,
      tempoBpm: s.tempoBpm ?? null,
      error,
    });
  }
  report["H3_stems"] = stemChecks;
  report["stemKinds"] = stems.map((s) => s.kind);

  const edge = await launchEdge();
  try {
    await edge.cdp.send("Page.navigate", { url: `${ORIGIN}/#/record/${encodeURIComponent(args.id)}/seance` }, edge.session);
    const table = await evaluate<{ ready: boolean; marker?: string | null }>(edge, WAIT_FOR_TABLE);
    if (!table.ready) {
      report["note"] =
        "window.__gpTable never appeared in 30 s. The table did not mount, or the dev-only meter (task 1.1) is not in the running build.";
      report["blocked"] = edge.blocked;
      console.log(JSON.stringify(report, null, 2));
      return 1;
    }
    report["devMarker"] = table.marker ?? null;

    // H1: lanes.
    const lanes = await evaluate<LaneReport[]>(edge, LANES);
    report["H1_lanes"] = lanes;

    // H4: before any phrase.
    const before = await evaluate<PadsBefore>(edge, PADS_NOW);
    report["H4_beforePhrase"] = {
      padsReady: before.padsReady,
      phrase: before.phrase,
      ctxState: before.ctxState,
      padButtons: before.buttons,
      disabledCount: before.buttons.filter((b) => b.disabled).length,
    };

    // The phrase: typed (--start/--end), else the loudest 2 s of the lane the card shows first.
    const readyLanes = lanes.filter((l) => l.duration !== null);
    const uiLane = args.lane ?? before.laneSelect ?? readyLanes[0]?.kind ?? null;
    if (uiLane === null) {
      report["note"] = "No lane has a decoded buffer, so there is no phrase to probe (H3 or a load failure).";
      report["blocked"] = edge.blocked;
      console.log(JSON.stringify(report, null, 2));
      return 1;
    }
    const uiLaneReport = lanes.find((l) => l.kind === uiLane);
    const uiDuration = uiLaneReport?.duration ?? 0;
    const phraseStart = args.start ?? uiLaneReport?.loudestStart ?? 0;
    const phraseEnd = args.end ?? Math.min(uiDuration, phraseStart + 2);

    // H1, H2: slice peaks at rate 1 and at each lane's lock rate, for every ready lane.
    const sessionTempo = (await evaluate<number>(edge, `window.__gpTable.engine.getState().tempo`)) || 90;
    const lockRates: Record<string, number | null> = {};
    for (const l of readyLanes) {
      const bpm = stems.find((s) => s.kind === l.kind)?.tempoBpm;
      lockRates[l.kind] =
        typeof bpm === "number" && bpm > 0 ? await evaluate<number | null>(edge, `import("/src/app/audio/tempo.ts").then((m) => { const k = m.lockFor(${bpm}, ${sessionTempo}); return k ? k.rate : null; })`) : null;
    }
    const windows: Array<{ lane: string; name: string; start: number; end: number }> = [];
    for (const l of readyLanes) {
      const dur = l.duration ?? 0;
      if (l.kind === uiLane) windows.push({ lane: l.kind, name: args.start !== null ? "typed" : "chosen (loudest 2 s)", start: phraseStart, end: phraseEnd });
      else windows.push({ lane: l.kind, name: "same span as chosen", start: phraseStart, end: Math.min(dur, phraseEnd) });
      windows.push({ lane: l.kind, name: "first 2 s", start: 0, end: Math.min(dur, 2) });
    }
    const slices = await evaluate<SliceReport[]>(edge, slicesExpression(windows, lockRates));
    report["sessionTempo"] = sessionTempo;
    report["H1_H2_slicePeaks"] = slices;

    // The user path: pick the lane, type the phrase, press "Slice into pads".
    const typed = await evaluate<{ ok: boolean; why?: string }>(edge, SET_PHRASE(uiLane, phraseStart, phraseEnd));
    report["typedPhrase"] = { lane: uiLane, start: phraseStart, end: phraseEnd, result: typed };
    let hits: HitReport[] = [];
    if (typed.ok) {
      await click(edge, ".st-phrase-slice");
      const padsWait = await evaluate<{ ready: boolean }>(edge, WAIT_PADS);
      report["padsAfterSlice"] = padsWait;
      const after = await evaluate<PadsBefore>(edge, PADS_NOW);
      report["H4_afterPhrase"] = {
        padsReady: after.padsReady,
        phrase: after.phrase,
        ctxState: after.ctxState,
        padButtons: after.buttons,
        disabledCount: after.buttons.filter((b) => b.disabled).length,
      };

      // H5: 8 hits with the real mouse. A click is a user gesture, as it is for a person.
      if (padsWait.ready) {
        for (let i = 0; i < HITS; i++) {
          await click(edge, ".st-pad", i);
          const h = await evaluate<{
            meter: { plays: number; lastIndex: number; lastBufferPeak: number; lastOutputPeak: number };
            ctxState: string | null;
            flash: string | null;
          }>(edge, AFTER_HIT(i));
          hits.push({
            pad: i,
            key: KEYS[i] ?? "?",
            plays: h.meter.plays,
            lastIndex: h.meter.lastIndex,
            lastBufferPeak: h.meter.lastBufferPeak,
            lastOutputPeak: h.meter.lastOutputPeak,
            ctxState: h.ctxState,
            dataFlash: h.flash,
          });
        }
      }
    } else {
      hits = [];
    }
    report["H5_hits"] = hits;
    report["blocked"] = edge.blocked;

    // Indications only. The root cause is decided from the values above in task 1.3.
    const chosenSlices = slices.filter((s) => s.lane === uiLane && s.window.name !== "first 2 s");
    const chosen = chosenSlices[0];
    const others = slices.filter((s) => s.lane !== uiLane && s.window.name === "same span as chosen");
    const lanesList = lanes.filter((l) => l.duration !== null);
    report["indications"] = {
      H1_chosenLaneRate1AllQuiet: chosen ? quiet(chosen.rate1) : null,
      H1_otherLanesRate1Loud: others.map((o) => ({ lane: o.lane, loud: loud(o.rate1) })),
      H1_chosenLaneWholeBufferPeak: uiLaneReport?.wholeBufferPeak ?? null,
      H2_rate1Loud_lockRateQuiet: chosen ? loud(chosen.rate1) === true && quiet(chosen.atLockRate) === true : null,
      H3_anyStemFailed: stemChecks.some((s) => !s.bytesMatch) || lanesList.length < stems.length,
      H4_padsReadyBeforePhrase: before.padsReady,
      H4_allEightDisabledBeforePhrase: before.buttons.length === 8 && before.buttons.every((b) => b.disabled),
      H5_bufferLoudOutputQuiet: hits.length > 0 ? hits.some((h) => h.lastBufferPeak > SILENT && h.lastOutputPeak <= SILENT) : null,
      H5_ctxStatesDuringHits: [...new Set(hits.map((h) => h.ctxState))],
      note: "Hints from the numbers, not a verdict. Task 1.3 reads the values and picks the decision-table row.",
    };
    console.log(JSON.stringify(report, null, 2));
    return 0;
  } finally {
    await edge.close();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    console.error(`The probe failed: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  },
);
