import type { Arrivals, CrateContents, CrateSummary, ListItem, RecordDetail, RecordSleeve, StemInfo } from "./types.js";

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

function parseStem(x: unknown): StemInfo {
  if (!isObject(x)) return shape("stem is not an object");
  const url = str(x, "url", "stem");
  // The app only ever plays audio from its own origin's /audio/ path.
  if (!url.startsWith("/audio/") || url.startsWith("//")) return shape("stem.url is not an /audio/ path");
  return { kind: str(x, "kind", "stem"), format: str(x, "format", "stem"), bytes: int(x, "bytes", "stem"), url };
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
  return detail;
}

export interface Api {
  crates(signal?: AbortSignal): Promise<CrateSummary[]>;
  crate(crate: string, signal?: AbortSignal): Promise<CrateContents>;
  arrivals(year: number, signal?: AbortSignal): Promise<Arrivals>;
  record(id: string, signal?: AbortSignal): Promise<RecordDetail>;
}

function isAbort(e: unknown): boolean {
  return e instanceof Error && e.name === "AbortError";
}

export function createApi(fetcher: Fetcher = (input, init) => fetch(input, init)): Api {
  async function getJson(path: string, signal?: AbortSignal): Promise<Json> {
    let res: Response;
    try {
      res = await fetcher(path, signal === undefined ? { headers: { accept: "application/json" } } : { headers: { accept: "application/json" }, signal });
    } catch (e) {
      if (isAbort(e)) throw e;
      throw new ApiError("network", "The shop could not be reached.");
    }
    if (!res.ok) throw new ApiError("status", `The shop answered ${res.status}.`, res.status);
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      return shape("the body is not JSON");
    }
    if (!isObject(body)) return shape("the body is not an object");
    return body;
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
  };
}
