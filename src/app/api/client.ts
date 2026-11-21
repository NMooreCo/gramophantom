import type { Arrivals, CrateContents, CrateSummary, ListItem } from "./types.js";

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

export interface Api {
  crates(signal?: AbortSignal): Promise<CrateSummary[]>;
  crate(crate: string, signal?: AbortSignal): Promise<CrateContents>;
  arrivals(year: number, signal?: AbortSignal): Promise<Arrivals>;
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
  };
}
