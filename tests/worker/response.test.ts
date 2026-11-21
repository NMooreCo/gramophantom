import { afterEach, describe, expect, it, vi } from "vitest";
import { badRequest, json, logRefusal, methodNotAllowed, refusal } from "../../src/worker/response.js";

const headersOf = (r: Response) => Object.fromEntries([...r.headers.entries()].sort());

afterEach(() => vi.restoreAllMocks());

describe("refusal", () => {
  it("is a 404 with fixed headers and body", async () => {
    const r = refusal();
    expect(r.status).toBe(404);
    expect(await r.text()).toBe('{"error":"not-found"}');
    expect(r.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("gives GET and HEAD the same status and headers, with an empty body only for HEAD", async () => {
    const get = refusal("GET");
    const head = refusal("HEAD");
    expect(head.status).toBe(get.status);
    expect(headersOf(head)).toEqual(headersOf(get));
    expect(await get.text()).not.toBe("");
    expect(await head.text()).toBe("");
  });

  // Pins what workerd does with an explicit Content-Length on a bodiless HEAD response.
  // Found: workerd keeps it. If a future workerd drops it, this test fails and the header is
  // removed from the refusal for both GET and HEAD (design Decisions, item 7).
  it("keeps Content-Length on a bodiless HEAD response, equal to the GET body length", async () => {
    const get = refusal("GET");
    const head = refusal("HEAD");
    const length = new TextEncoder().encode(await get.clone().text()).length;
    expect(get.headers.get("content-length")).toBe(String(length));
    expect(head.headers.get("content-length")).toBe(String(length));
  });

  it("takes nothing from the caller but the method", () => {
    expect(refusal.length).toBeLessThanOrEqual(1);
  });
});

describe("methodNotAllowed, json and badRequest", () => {
  it("sends 405 with Allow and no-store", () => {
    const r = methodNotAllowed("GET");
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("GET");
    expect(r.headers.get("cache-control")).toBe("no-store");
  });

  it("sends JSON with no-store", async () => {
    const r = json({ a: 1 });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ a: 1 });
  });

  it("sends a 400 that names no record", async () => {
    const r = badRequest("q is required");
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "bad-request", message: "q is required" });
  });
});

describe("logRefusal", () => {
  it("logs the reason and an id with the id shape", () => {
    const lines: string[] = [];
    logRefusal("rating-pending", "columbia-14093-d", (l) => lines.push(l));
    expect(lines.map((l) => JSON.parse(l))).toEqual([{ event: "refusal", reason: "rating-pending", id: "columbia-14093-d" }]);
  });

  it("logs no id when the text does not have the id shape", () => {
    const lines: string[] = [];
    for (const id of ["Bad Id", "x\n{\"event\":\"forged\"}", "../etc", "", "A", undefined, null]) {
      logRefusal("unknown", id as string, (l) => lines.push(l));
    }
    for (const line of lines) {
      expect(line).not.toContain("\n");
      expect(JSON.parse(line)).toEqual({ event: "refusal", reason: "unknown", id: null });
    }
  });

  it("never logs a title, performer or note, because it is never given one", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    logRefusal("withdrawn", "side-1");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(logRefusal.length).toBeLessThanOrEqual(3);
    expect(spy.mock.calls[0]?.[0]).toBe('{"event":"refusal","reason":"withdrawn","id":"side-1"}');
  });
});
