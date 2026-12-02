import { ribbonLabel } from "../lib/seance.js";
import type {
  Arrivals,
  CrateContents,
  CrateSummary,
  EvidenceItem,
  ListItem,
  LoopPoint,
  RecordDetail,
  RecordEvidence,
  RecordRights,
  SideEvidence,
  RecordSleeve,
  SearchResult,
  StemInfo,
  WithheldStem,
} from "./types.js";

export type ApiErrorKind = "network" | "status" | "shape";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;

  constructor(kind: ApiErrorKind, message: string, status: number | null = null) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
  }
}

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

type Json = Record<string, unknown>;

function isObject(x: unknown): x is Json {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function shape(what: string): never {
  throw new ApiError("shape", `Unexpected response: ${what}.`);
}

function str(o: Json, key: string, what: string): string {
  const v = o[key];
  if (typeof v !== "string") return shape(`${what}.${key} is not a string`);
  return v;
}

function int(o: Json, key: string, what: string): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isInteger(v)) return shape(`${what}.${key} is not a whole number`);
  return v;
}

function array(o: Json, key: string, what: string): unknown[] {
  const v = o[key];
  if (!Array.isArray(v)) return shape(`${what}.${key} is not a list`);
  return v;
}

export function parseCrateSummary(x: unknown): CrateSummary {
  if (!isObject(x)) return shape("crate entry is not an object");
  return { crate: str(x, "crate", "crate"), name: str(x, "name", "crate"), count: int(x, "count", "crate") };
}

export function parseListItem(x: unknown): ListItem {
  if (!isObject(x)) return shape("record is not an object");
  const status = x["status"];
  if (status !== "cleared" && status !== "arriving") return shape("record.status is not cleared or arriving");
  const item: ListItem = {
    id: str(x, "id", "record"),
    artist: str(x, "artist", "record"),
    title: str(x, "title", "record"),
    year: int(x, "year", "record"),
    style: str(x, "style", "record"),
    status,
  };
  const freeOn = x["freeOn"];
  if (freeOn !== undefined) {
    if (typeof freeOn !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(freeOn)) return shape("record.freeOn is not YYYY-MM-DD");
    item.freeOn = freeOn;
  }
  if (status === "arriving" && item.freeOn === undefined) return shape("an arriving record has no freeOn");
  const note = x["contentNote"];
  if (note !== undefined) {
    if (typeof note !== "string") return shape("record.contentNote is not a string");
    item.contentNote = note;
  }
  return item;
}

function parseRecords(o: Json, what: string): ListItem[] {
  return array(o, "records", what).map(parseListItem);
}

function nullableStr(o: Json, key: string, what: string): string | null {
  const v = o[key];
  if (v === null) return null;
  if (typeof v !== "string") return shape(`${what}.${key} is not a string or null`);
  return v;
}

function strings(o: Json, key: string, what: string): string[] {
  return array(o, key, what).map((v) => (typeof v === "string" ? v : shape(`${what}.${key} holds a non-string`)));
}

function object(o: Json, key: string, what: string): Json {
  const v = o[key];
  if (!isObject(v)) return shape(`${what}.${key} is not an object`);
  return v;
}

function parseSleeve(x: Json): RecordSleeve {
  return {
    title: str(x, "title", "sleeve"),
    performers: str(x, "performers", "sleeve"),
    personnel: strings(x, "personnel", "sleeve"),
    year: int(x, "year", "sleeve"),
    label: nullableStr(x, "label", "sleeve"),
    catalogNumber: nullableStr(x, "catalogNumber", "sleeve"),
    recorded: nullableStr(x, "recorded", "sleeve"),
    crate: str(x, "crate", "sleeve"),
  };
}

/** The app only ever reads audio from its own origin's /audio/ path. */
function isAudioPath(url: string): boolean {
  return url.startsWith("/audio/") && !url.startsWith("//");
}

function parseStem(x: unknown): StemInfo {
  if (!isObject(x)) return shape("stem is not an object");
  const url = str(x, "url", "stem");
  if (!isAudioPath(url)) return shape("stem.url is not an /audio/ path");
  const stem: StemInfo = { kind: str(x, "kind", "stem"), format: str(x, "format", "stem"), bytes: int(x, "bytes", "stem"), url };
  // A bad tempo never fails the record; the stem just has no tempo.
  const tempo = x["tempoBpm"];
  if (typeof tempo === "number" && Number.isFinite(tempo) && tempo > 0) stem.tempoBpm = tempo;
  const beats = x["beats"];
  if (beats !== undefined) stem.beats = parseBeats(beats);
  const loops = x["loopPoints"];
  if (loops !== undefined) stem.loopPoints = parseLoopPoints(loops);
  const key = x["musicalKey"];
  if (key !== undefined) stem.musicalKey = parseMusicalKey(key);
  return stem;
}

function parseBeats(v: unknown): number[] {
  if (!Array.isArray(v) || v.length < 2 || v.length > 20_000) return shape("stem.beats is not 2 to 20000 numbers");
  let prev = -1;
  for (const b of v) {
    if (typeof b !== "number" || !Number.isFinite(b) || b < 0 || b <= prev) return shape("stem.beats is not increasing finite times");
    prev = b;
  }
  return v as number[];
}

const MUSICAL_KEY = /^(?:C|C#|D|D#|E|F|F#|G|G#|A|A#|B) (?:major|minor) ([+-]\d{1,2})c$/;

function parseMusicalKey(v: unknown): string {
  if (typeof v !== "string") return shape("stem.musicalKey is not a string");
  const m = MUSICAL_KEY.exec(v);
  const cents = m?.[1] === undefined ? NaN : Number(m[1]);
  if (!(cents >= -50 && cents <= 50)) return shape("stem.musicalKey is not a valid key");
  return v;
}

function parseLoopPoints(v: unknown): LoopPoint[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > 16) return shape("stem.loopPoints is not 1 to 16 entries");
  return v.map((p): LoopPoint => {
    if (!isObject(p)) return shape("stem.loopPoints holds a non-object");
    const s = p["startSec"];
    const e = p["endSec"];
    if (typeof s !== "number" || typeof e !== "number" || !Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e <= s) {
      return shape("stem.loopPoints holds an invalid loop");
    }
    return { startSec: s, endSec: e };
  });
}

function parseWithheld(v: unknown): WithheldStem[] {
  if (!Array.isArray(v)) return shape("record.withheld is not a list");
  return v.map((w): WithheldStem => {
    if (!isObject(w)) return shape("withheld entry is not an object");
    const keys = Object.keys(w);
    if (keys.length !== 1 || keys[0] !== "kind") return shape("withheld entry has keys other than kind");
    const kind = w["kind"];
    if (typeof kind !== "string" || ribbonLabel(kind) === null) return shape("withheld entry kind is not a stem kind");
    return { kind };
  });
}

function parseRights(x: unknown): RecordRights {
  if (!isObject(x)) return shape("record.rights is not an object");
  const rule = x["rule"];
  const ruleObj = isObject(rule) ? rule : {};
  const ruleText = (key: string): string | null => {
    const v = ruleObj[key];
    return typeof v === "string" ? v : null;
  };
  return {
    rule: { recording: ruleText("recording"), song: ruleText("song") },
    freeOn: nullableStr(x, "freeOn", "rights"),
    reason: str(x, "reason", "rights"),
    evaluatedOn: str(x, "evaluatedOn", "rights"),
  };
}

/** Reads GET /api/records/:id. Optional keys stay absent when the API leaves them out. */
export function parseRecordDetail(x: unknown): RecordDetail {
  if (!isObject(x)) return shape("record is not an object");
  const detail: RecordDetail = {
    ...parseListItem(x),
    sleeve: parseSleeve(object(x, "sleeve", "record")),
    credit: str(x, "credit", "record"),
    archiveCredit: (() => {
      const a = object(x, "archiveCredit", "record");
      return { text: str(a, "text", "archiveCredit"), url: nullableStr(a, "url", "archiveCredit") };
    })(),
  };
  const bio = x["bio"];
  if (bio !== undefined) {
    if (!isObject(bio)) return shape("record.bio is not an object");
    detail.bio = { text: str(bio, "text", "bio"), sources: strings(bio, "sources", "bio") };
  }
  const stems = x["stems"];
  if (stems !== undefined) {
    if (!Array.isArray(stems)) return shape("record.stems is not a list");
    detail.stems = stems.map(parseStem);
  }
  const withheld = x["withheld"];
  if (withheld !== undefined) detail.withheld = parseWithheld(withheld);
  const rights = x["rights"];
  if (rights !== undefined) detail.rights = parseRights(rights);
  // The evidence is shown, never decided on. A block that does not read cleanly is left out; it never fails the record.
  const evidence = parseEvidence(x["evidence"]);
  if (evidence !== undefined) detail.evidence = evidence;
  return detail;
}

function parseEvidenceItems(v: unknown): EvidenceItem[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const items: EvidenceItem[] = [];
  for (const it of v) {
    if (!isObject(it)) return undefined;
    const { url, quote, kind } = it;
    if (typeof url !== "string" || typeof quote !== "string" || typeof kind !== "string") return undefined;
    items.push({ url, quote, kind });
  }
  return items;
}

function parseSideEvidence(v: unknown): SideEvidence | undefined {
  if (!isObject(v)) return undefined;
  const items = parseEvidenceItems(v["items"]);
  if (items === undefined) return undefined;
  const notes = v["notes"];
  return { items, notes: typeof notes === "string" && notes.trim() !== "" ? notes : null };
}

/** Reads the optional evidence block, or returns undefined when it is absent or does not have the expected shape. */
export function parseEvidence(x: unknown): RecordEvidence | undefined {
  if (!isObject(x)) return undefined;
  const issue = parseSideEvidence(x["issue"]);
  const song = parseSideEvidence(x["song"]);
  if (issue === undefined || song === undefined) return undefined;
  const songObj = x["song"] as Json;
  const composers = Array.isArray(songObj["composers"]) ? songObj["composers"].filter((c): c is string => typeof c === "string") : [];
  return { issue, song: { ...song, composers } };
}

export interface ShareResult {
  id: string;
}

export interface Api {
  crates(signal?: AbortSignal): Promise<CrateSummary[]>;
  crate(crate: string, signal?: AbortSignal): Promise<CrateContents>;
  arrivals(year: number, signal?: AbortSignal): Promise<Arrivals>;
  record(id: string, signal?: AbortSignal): Promise<RecordDetail>;
  search(q: string, signal?: AbortSignal): Promise<SearchResult>;
  /** Posts the Project text, and only that. A 429 arrives as ApiError with status 429. */
  shareSong(projectText: string, signal?: AbortSignal): Promise<ShareResult>;
  /** Reads a shared song. `project` is unvalidated wire JSON; the caller parses it. */
  sharedSong(id: string, signal?: AbortSignal): Promise<{ id: string; project: unknown }>;
  /** The provenance text, unchanged. The caller must already hold the user's US-use confirmation. */
  provenance(id: string, signal?: AbortSignal): Promise<string>;
  /**
   * Fetches a same-origin /audio/ file as a Blob. With `onProgress`, the body is read as a stream and
   * the callback gets the fraction 0 to 1 after each chunk, or null when Content-Length is unknown.
   */
  file(url: string, signal?: AbortSignal, onProgress?: ProgressCallback): Promise<Blob>;
}

/** Fraction 0 to 1 of a body read so far, or null when the total size is unknown. */
export type ProgressCallback = (fraction: number | null) => void;

/** Reads a response body as a stream, reporting progress; falls back to `blob()` with no stream. */
export async function readBlobWithProgress(res: Response, onProgress: ProgressCallback): Promise<Blob> {
  const type = res.headers.get("content-type") ?? "";
  const total = Number(res.headers.get("content-length"));
  const known = Number.isFinite(total) && total > 0;
  if (res.body === null) {
    const blob = await res.blob();
    onProgress(1);
    return blob;
  }
  const reader = res.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  onProgress(known ? 0 : null);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value as Uint8Array<ArrayBuffer>);
    got += value.byteLength;
    onProgress(known ? Math.min(1, got / total) : null);
  }
  onProgress(1);
  return new Blob(parts, { type });
}

export interface ApiOptions {
  /** Milliseconds before a request is given up as a network failure. Default 10 000. */
  timeoutMs?: number;
}

function isAbort(e: unknown): boolean {
  return e instanceof Error && e.name === "AbortError";
}

export function createApi(fetcher: Fetcher = (input, init) => fetch(input, init), options: ApiOptions = {}): Api {
  const timeoutMs = options.timeoutMs ?? 10_000;

  /**
   * Runs one request and reads its body under a single timeout. A timer abort becomes
   * ApiError("network"); an abort from the caller's signal rethrows as an abort.
   */
  async function run<T>(
    path: string,
    accept: string,
    signal: AbortSignal | undefined,
    read: (res: Response) => Promise<T>,
    request?: { method: string; contentType: string; body: string },
  ): Promise<T> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort("timeout");
    }, timeoutMs);
    const onCaller = (): void => controller.abort(signal?.reason);
    if (signal !== undefined) {
      if (signal.aborted) onCaller();
      else signal.addEventListener("abort", onCaller, { once: true });
    }
    try {
      let res: Response;
      try {
        res =
          request === undefined
            ? await fetcher(path, { headers: { accept }, signal: controller.signal })
            : await fetcher(path, {
                method: request.method,
                headers: { accept, "content-type": request.contentType },
                body: request.body,
                signal: controller.signal,
              });
      } catch (e) {
        if (timedOut) throw new ApiError("network", "The shop took too long to answer.");
        if (isAbort(e)) throw e;
        throw new ApiError("network", "The shop could not be reached.");
      }
      if (!res.ok) throw new ApiError("status", `The shop answered ${res.status}.`, res.status);
      try {
        return await read(res);
      } catch (e) {
        if (e instanceof ApiError) throw e;
        if (timedOut) throw new ApiError("network", "The shop took too long to answer.");
        if (isAbort(e)) throw e;
        throw new ApiError("network", "The shop could not be reached.");
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onCaller);
    }
  }

  async function getJson(path: string, signal?: AbortSignal, request?: { method: string; contentType: string; body: string }): Promise<Json> {
    return run(path, "application/json", signal, async (res) => {
      let body: unknown;
      try {
        body = await res.json();
      } catch (e) {
        if (isAbort(e)) throw e;
        return shape("the body is not JSON");
      }
      if (!isObject(body)) return shape("the body is not an object");
      return body;
    }, request);
  }

  return {
    async crates(signal) {
      const body = await getJson("/api/crates", signal);
      return array(body, "crates", "response").map(parseCrateSummary);
    },
    async crate(crate, signal) {
      const body = await getJson(`/api/crates/${encodeURIComponent(crate)}`, signal);
      return { crate: str(body, "crate", "response"), name: str(body, "name", "response"), records: parseRecords(body, "response") };
    },
    async arrivals(year, signal) {
      const body = await getJson(`/api/arrivals?year=${encodeURIComponent(String(year))}`, signal);
      return { year: int(body, "year", "response"), records: parseRecords(body, "response") };
    },
    async record(id, signal) {
      return parseRecordDetail(await getJson(`/api/records/${encodeURIComponent(id)}`, signal));
    },
    async search(q, signal) {
      const body = await getJson(`/api/search?q=${encodeURIComponent(q)}`, signal);
      return { query: str(body, "query", "response"), records: parseRecords(body, "response") };
    },
    async shareSong(projectText, signal) {
      const body = await getJson("/api/songs", signal, { method: "POST", contentType: "application/json", body: projectText });
      return { id: str(body, "id", "response") };
    },
    async sharedSong(id, signal) {
      const body = await getJson(`/api/songs/${encodeURIComponent(id)}`, signal);
      if (!("project" in body)) return shape("response.project is missing");
      return { id: str(body, "id", "response"), project: body["project"] };
    },
    provenance(id, signal) {
      return run(`/api/records/${encodeURIComponent(id)}/provenance?us=confirmed`, "text/plain", signal, (res) => res.text());
    },
    file(url, signal, onProgress) {
      if (!isAudioPath(url)) return Promise.reject(new ApiError("shape", "Unexpected response: the file url is not an /audio/ path."));
      return run(url, "*/*", signal, (res) => (onProgress === undefined ? res.blob() : readBlobWithProgress(res, onProgress)));
    },
  };
}
