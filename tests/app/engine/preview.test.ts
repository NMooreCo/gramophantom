import { describe, expect, it } from "vitest";
import { createPreview, PREVIEW_FAILURE_MESSAGE } from "../../../src/app/engine/preview";
import type { Needle, NeedleEventName, NeedleListener } from "../../../src/app/engine/needle";
import { nowPlaying } from "../../../src/app/lib/nowPlaying";

class FakeNeedle implements Needle {
  position = 0;
  paused = true;
  url = "";
  disposed = false;
  connected = false;
  failPlay = false;
  private ls = new Map<NeedleEventName, Set<NeedleListener>>();
  arm(url: string) {
    this.url = url;
  }
  connect() {
    this.connected = true;
  }
  async play() {
    if (this.failPlay) throw new Error("decode");
    this.paused = false;
    this.emit("playing");
  }
  pause() {
    this.paused = true;
    this.emit("pause");
  }
  get playing() {
    return !this.paused;
  }
  setTake() {}
  element = null;
  on(type: NeedleEventName, fn: NeedleListener) {
    const set = this.ls.get(type) ?? new Set<NeedleListener>();
    this.ls.set(type, set);
    set.add(fn);
    return () => void set.delete(fn);
  }
  dispose() {
    this.disposed = true;
    this.ls.clear();
  }
  emit(type: NeedleEventName) {
    for (const fn of [...(this.ls.get(type) ?? [])]) fn({ type });
  }
}

function setup() {
  const needles: FakeNeedle[] = [];
  const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
  let ensured = 0;
  const p = createPreview({
    createNeedle: () => {
      const n = new FakeNeedle();
      needles.push(n);
      return n;
    },
    ensure: () => void ensured++,
    setTimeout: (fn, ms) => timers.push({ fn, ms, live: true }) - 1,
    clearTimeout: (h) => {
      const t = timers[h as number];
      if (t) t.live = false;
    },
  });
  return { p, needles, timers, ensured: () => ensured };
}

describe("preview engine", () => {
  it("creates no context before a press, and claims, ensures, arms, connects, plays on press", async () => {
    nowPlaying.stop();
    const { p, needles, ensured } = setup();
    expect(ensured()).toBe(0);
    const r = p.press("rec 1", { title: "Blues" });
    expect(ensured()).toBe(1);
    expect(needles[0]!.url).toBe("/audio/rec%201/original");
    expect(needles[0]!.connected).toBe(true);
    expect(nowPlaying.getState()).toMatchObject({ owner: "preview", recordId: "rec 1", title: "Blues" });
    await expect(r).resolves.toEqual({ ok: true });
    p.stop();
    expect(nowPlaying.getState().owner).toBeNull();
  });

  it("stops at 15 s, from the timer, and a timer that fires early re-arms", async () => {
    nowPlaying.stop();
    const { p, needles, timers } = setup();
    await p.press("a", { title: "A" });
    const n = needles[0]!;
    expect(timers[0]!.ms).toBe(15000);
    n.position = 14.5;
    timers[0]!.fn();
    expect(n.disposed).toBe(false);
    expect(timers[1]!.ms).toBe(500);
    n.position = 15;
    timers[1]!.fn();
    expect(n.disposed).toBe(true);
    expect(nowPlaying.getState().owner).toBeNull();
  });

  it("stops from a timeupdate check, and pausing keeps the position and tracks state", async () => {
    nowPlaying.stop();
    const { p, needles, timers } = setup();
    await p.press("a", { title: "A" });
    const n = needles[0]!;
    n.position = 6;
    n.pause();
    expect(nowPlaying.getState().state).toBe("paused");
    expect(timers[0]!.live).toBe(false);
    await p.press("a", { title: "A" }); // same record resumes
    expect(n.position).toBe(6);
    expect(nowPlaying.getState().state).toBe("playing");
    expect(timers[1]!.ms).toBe(9000);
    n.position = 15.1;
    n.emit("timeupdate");
    expect(n.disposed).toBe(true);
    expect(p.activeId).toBeNull();
  });

  it("reports a failure, clears nowPlaying and allows another press", async () => {
    nowPlaying.stop();
    const { p, needles } = setup();
    const seen: string[] = [];
    const first = p.press("a", { title: "A", onFailure: (m) => seen.push(m) });
    needles[0]!.failPlay = true; // play() was already called; use the error event instead
    needles[0]!.emit("error");
    await first;
    expect(seen).toEqual([PREVIEW_FAILURE_MESSAGE]);
    expect(nowPlaying.getState().owner).toBeNull();
    expect(needles[0]!.disposed).toBe(true);
    const second = await p.press("a", { title: "A" });
    expect(second).toEqual({ ok: true });
    expect(needles).toHaveLength(2);
    p.stop();
  });

  it("reports a play() rejection as a failed result", async () => {
    nowPlaying.stop();
    const needle = new FakeNeedle();
    needle.failPlay = true;
    const p = createPreview({ createNeedle: () => needle, ensure: () => undefined });
    const seen: string[] = [];
    const r = await p.press("a", { title: "A", onFailure: (m) => seen.push(m) });
    expect(r).toEqual({ ok: false, message: PREVIEW_FAILURE_MESSAGE });
    expect(seen).toHaveLength(1);
    expect(nowPlaying.getState().owner).toBeNull();
  });

  it("a second record stops the first", async () => {
    nowPlaying.stop();
    const { p, needles } = setup();
    await p.press("a", { title: "A" });
    await p.press("b", { title: "B" });
    expect(needles[0]!.disposed).toBe(true);
    expect(nowPlaying.getState().recordId).toBe("b");
    p.stop();
  });
});
