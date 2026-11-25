import { describe, expect, it, vi } from "vitest";
import { createGuestCache } from "../../../src/app/engine/guestCache.js";

const buf = (tag: string): AudioBuffer => ({ tag }) as unknown as AudioBuffer;

function rig(opts: { fail?: number | "error"; delayMs?: number } = {}) {
  const fetchFile = vi.fn(async (_url: string, signal: AbortSignal) => {
    if (opts.delayMs !== undefined) {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, opts.delayMs);
        signal.addEventListener("abort", () => {
          clearTimeout(t);
          reject(new Error("aborted"));
        });
      });
    }
    if (opts.fail === "error") throw new Error("down");
    if (typeof opts.fail === "number") throw Object.assign(new Error("refused"), { status: opts.fail });
    return new Blob(["x"]);
  });
  const decode = vi.fn(async () => buf("decoded"));
  return { fetchFile, decode, cache: createGuestCache({ fetchFile, decode }) };
}

describe("the Guest_Cache", () => {
  it("loads each record and kind once and shares a request in flight", async () => {
    const { cache, fetchFile } = rig({ delayMs: 5 });
    const [a, b] = await Promise.all([cache.load("r", "voice", "/audio/a.mp3"), cache.load("r", "voice", "/audio/a.mp3")]);
    expect(a.ok && b.ok).toBe(true);
    expect(fetchFile).toHaveBeenCalledTimes(1);
    await cache.load("r", "voice", "/audio/a.mp3");
    expect(fetchFile).toHaveBeenCalledTimes(1); // cached
    expect(cache.get("r", "voice")).not.toBeNull();
    expect(cache.get("r", "band")).toBeNull();
    await cache.load("r", "band", "/audio/b.mp3");
    expect(fetchFile).toHaveBeenCalledTimes(2);
  });

  it("never keeps a failure, and says whether the Worker refused", async () => {
    const refused = rig({ fail: 404 });
    expect(await refused.cache.load("r", "voice", "/audio/a.mp3")).toEqual({ ok: false, reason: "refused" });
    expect(await refused.cache.load("r", "voice", "/audio/a.mp3")).toEqual({ ok: false, reason: "refused" });
    expect(refused.fetchFile).toHaveBeenCalledTimes(2); // not cached
    const down = rig({ fail: "error" });
    expect(await down.cache.load("r", "voice", "/audio/a.mp3")).toEqual({ ok: false, reason: "failed" });
    expect(down.cache.get("r", "voice")).toBeNull();
  });

  it("accepts only a same-origin /audio/ url and requests nothing otherwise", async () => {
    const { cache, fetchFile } = rig();
    for (const url of ["https://example.org/a.mp3", "//example.org/audio/a.mp3", "/api/records/x", "audio/a.mp3"]) {
      expect(await cache.load("r", "voice", url)).toEqual({ ok: false, reason: "refused" });
    }
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it("aborts a pending request on release and on a caller's signal, and drops every buffer", async () => {
    const a = rig({ delayMs: 50 });
    const pending = a.cache.load("r", "voice", "/audio/a.mp3");
    a.cache.release();
    expect(await pending).toEqual({ ok: false, reason: "cancelled" });
    const b = rig({ delayMs: 50 });
    const ctl = new AbortController();
    const p = b.cache.load("r", "voice", "/audio/a.mp3", ctl.signal);
    ctl.abort();
    expect(await p).toEqual({ ok: false, reason: "cancelled" });
    const c = rig();
    await c.cache.load("r", "voice", "/audio/a.mp3");
    c.cache.release();
    expect(c.cache.get("r", "voice")).toBeNull();
  });
});
