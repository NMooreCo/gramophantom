// Example tests for the meter clock (R11.1 to R11.6, R11.13, R11.14; task 6.2).
import { describe, expect, it } from "vitest";
import { createMeterClock, METER_WINDOW, type MeterReader, type MeterSink } from "../../../src/app/engine/meterClock";

/** The last element; a test that reads past the end fails loudly. */
function lastOf<T>(items: readonly T[]): T {
  const v = items[items.length - 1];
  if (v === undefined) throw new Error("expected at least one item");
  return v;
}

function frameClock() {
  const queue = new Map<number, (ms: number) => void>();
  let nextId = 1;
  let t = 0;
  const log = { requests: 0, cancels: 0, callbacksRun: 0 };
  return {
    log,
    deps: {
      request(cb: (ms: number) => void) {
        const id = nextId++;
        log.requests++;
        queue.set(id, cb);
        return id;
      },
      cancel(id: number) {
        log.cancels++;
        queue.delete(id);
      },
      now: () => t,
    },
    pending: () => queue.size,
    setTime(ms: number) {
      t = ms;
    },
    /** Runs the frame callbacks queued at this moment, once each. */
    frame(atMs?: number) {
      if (atMs !== undefined) t = atMs;
      const batch = Array.from(queue.entries());
      queue.clear();
      for (const [, cb] of batch) {
        log.callbacksRun++;
        cb(t);
      }
    },
  };
}

function reader(peaks: Array<number | "unavailable" | "throw"> | (() => number), seen?: Float32Array[]) {
  const state = { reads: 0, readsThisFrame: 0 };
  let i = 0;
  const r: MeterReader = {
    read(buffer) {
      state.reads++;
      state.readsThisFrame++;
      seen?.push(buffer);
      if (typeof peaks === "function") return peaks();
      const p = peaks[Math.min(i++, peaks.length - 1)];
      if (p === undefined) throw new Error("reader has no peaks");
      if (p === "throw") throw new Error("analyser gone");
      return p;
    },
  };
  return { r, state };
}

function sink() {
  const calls: Array<{ db: number; over: boolean }> = [];
  const state = { unavailable: 0, idle: 0 };
  const order: string[] = [];
  const s: MeterSink = {
    set: (db, over) => void (calls.push({ db, over }), order.push("set")),
    unavailable: () => void state.unavailable++,
    idle: () => void (state.idle++, order.push("idle")),
  };
  return { s, calls, state, order };
}

describe("meterClock", () => {
  it("reads each reader once per frame", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const a = reader([0.5]);
    const b = reader([0.25]);
    clock.add("a", a.r, sink().s);
    clock.add("b", b.r, sink().s);
    clock.setRunning(true, true, true);
    for (let f = 0; f < 5; f++) {
      fc.frame(f * 16);
      expect(a.state.reads).toBe(f + 1);
      expect(b.state.reads).toBe(f + 1);
    }
    expect(fc.pending()).toBe(1);
  });

  it("repeated setRunning(true) never queues a second frame", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const a = reader([0.5]);
    clock.add("a", a.r, sink().s);
    clock.setRunning(true, true, true);
    clock.setRunning(true, true, true);
    expect(fc.pending()).toBe(1);
    fc.frame();
    expect(a.state.reads).toBe(1);
  });

  it.each([
    ["stopped", false, true, true],
    ["not shown", true, false, true],
    ["hidden", true, true, false],
  ])("requests no frame while %s", (_n, playing, shown, visible) => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const a = reader([0.5]);
    clock.add("a", a.r, sink().s);
    clock.setRunning(playing, shown, visible);
    expect(fc.log.requests).toBe(0);
    expect(fc.pending()).toBe(0);
    fc.frame();
    expect(fc.log.callbacksRun).toBe(0);
    expect(a.state.reads).toBe(0);
  });

  it("goes quiet when any one condition drops, with nothing pending", () => {
    for (const [p, s, v] of [
      [false, true, true],
      [true, false, true],
      [true, true, false],
    ] as const) {
      const fc = frameClock();
      const clock = createMeterClock(fc.deps);
      clock.add("a", reader([0.5]).r, sink().s);
      clock.setRunning(true, true, true);
      fc.frame();
      clock.setRunning(p, s, v);
      expect(fc.pending()).toBe(0);
    }
  });

  it("resumes within one frame of setRunning(true)", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const a = reader([0.5]);
    const sk = sink();
    clock.add("a", a.r, sk.s);
    clock.setRunning(true, true, true);
    clock.setRunning(false, true, true);
    clock.setRunning(true, true, true);
    expect(fc.pending()).toBe(1);
    const before = sk.calls.length;
    fc.frame();
    expect(a.state.reads).toBe(1);
    expect(sk.calls.length).toBe(before + 1);
    expect(lastOf(sk.calls).db).toBeCloseTo(20 * Math.log10(0.5), 6);
  });

  it("setRunning(false) cancels the pending frame in the same call and silences every sink", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const sa = sink();
    const sb = sink();
    clock.add("a", reader([2]).r, sa.s);
    clock.add("b", reader([0.5]).r, sb.s);
    clock.setRunning(true, true, true);
    fc.frame(0);
    expect(lastOf(sa.calls).over).toBe(true);
    const cancelsBefore = fc.log.cancels;
    clock.setRunning(false, true, true);
    expect(fc.log.cancels).toBe(cancelsBefore + 1);
    expect(fc.pending()).toBe(0);
    for (const sk of [sa, sb]) {
      const last = lastOf(sk.calls);
      expect(last.db).toBe(Number.NEGATIVE_INFINITY);
      expect(last.over).toBe(false);
    }
  });

  it("holds the over mark for 1000 ms, then clears it", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    let peak = 2;
    const sk = sink();
    clock.add("a", reader(() => peak).r, sk.s);
    clock.setRunning(true, true, true);
    fc.frame(0);
    peak = 0.1;
    fc.frame(500);
    expect(lastOf(sk.calls).over).toBe(true);
    fc.frame(1000);
    expect(lastOf(sk.calls).over).toBe(true);
    fc.frame(1001);
    expect(lastOf(sk.calls).over).toBe(false);
  });

  it("clears the over mark on stop, and it stays clear on restart", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    let peak = 2;
    const sk = sink();
    clock.add("a", reader(() => peak).r, sk.s);
    clock.setRunning(true, true, true);
    fc.frame(0);
    clock.setRunning(false, true, true);
    expect(lastOf(sk.calls).over).toBe(false);
    peak = 0.1;
    clock.setRunning(true, true, true);
    fc.frame(100);
    expect(lastOf(sk.calls).over).toBe(false);
  });

  it("clear(key) drops the held over mark inside the old hold window; a new over shows it again", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    let peak = 2;
    const sk = sink();
    clock.add("a", reader(() => peak).r, sk.s);
    clock.setRunning(true, true, true);
    fc.frame(0);
    expect(lastOf(sk.calls).over).toBe(true);
    peak = 0.1;
    clock.clear("a");
    expect(lastOf(sk.calls).over).toBe(false);
    fc.frame(500);
    expect(lastOf(sk.calls).over).toBe(false);
    peak = 2;
    fc.frame(600);
    expect(lastOf(sk.calls).over).toBe(true);
  });

  it("clear of an unknown key does nothing", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const sk = sink();
    clock.add("a", reader([0.5]).r, sk.s);
    clock.clear("nope");
    expect(sk.calls).toHaveLength(0);
  });

  it("remove runs the disconnect once and stops reading that meter", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const a = reader([0.5]);
    const b = reader([0.5]);
    let disc = 0;
    const remove = clock.add("a", a.r, sink().s, () => void disc++);
    clock.add("b", b.r, sink().s);
    clock.setRunning(true, true, true);
    remove();
    remove();
    expect(disc).toBe(1);
    fc.frame();
    expect(a.state.reads).toBe(0);
    expect(b.state.reads).toBe(1);
    clock.dispose();
    expect(disc).toBe(1);
  });

  it("dispose runs each disconnect once and cancels the pending frame", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    let count0 = 0;
    let count1 = 0;
    clock.add("a", reader([0.5]).r, sink().s, () => void count0++);
    clock.add("b", reader([0.5]).r, sink().s, () => void count1++);
    clock.setRunning(true, true, true);
    expect(fc.pending()).toBe(1);
    clock.dispose();
    clock.dispose();
    expect([count0, count1]).toEqual([1, 1]);
    expect(fc.pending()).toBe(0);
    clock.setRunning(true, true, true);
    expect(fc.pending()).toBe(0);
  });

  it("a throwing reader calls unavailable() once and the other meters keep updating", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const bad = reader(["throw"]);
    const good = reader([0.5]);
    const sb = sink();
    const sg = sink();
    clock.add("bad", bad.r, sb.s);
    clock.add("good", good.r, sg.s);
    clock.setRunning(true, true, true);
    for (let f = 0; f < 3; f++) fc.frame(f * 16);
    expect(sb.state.unavailable).toBe(1);
    expect(bad.state.reads).toBe(1);
    expect(sg.calls.length).toBe(3);
    expect(good.state.reads).toBe(3);
  });

  it('an "unavailable" reader calls unavailable() once and the other meters keep updating', () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const bad = reader(["unavailable"]);
    const good = reader([0.5]);
    const sb = sink();
    const sg = sink();
    clock.add("bad", bad.r, sb.s);
    clock.add("good", good.r, sg.s);
    clock.setRunning(true, true, true);
    for (let f = 0; f < 3; f++) fc.frame(f * 16);
    expect(sb.state.unavailable).toBe(1);
    expect(sb.calls.length).toBe(0);
    expect(sg.calls.length).toBe(3);
    clock.setRunning(false, true, true);
    expect(sb.state.unavailable).toBe(1);
  });

  it("passes the same 2048-sample buffer to every read across frames", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const seen: Float32Array[] = [];
    clock.add("a", reader([0.5], seen).r, sink().s);
    clock.add("b", reader([0.5], seen).r, sink().s);
    clock.setRunning(true, true, true);
    for (let f = 0; f < 4; f++) fc.frame(f * 16);
    const first = seen[0];
    if (first === undefined) throw new Error("no reads");
    expect(METER_WINDOW).toBe(2048);
    expect(seen.length).toBe(8);
    expect(first.length).toBe(2048);
    expect(seen.every((b) => b === first)).toBe(true);
  });
});

describe("meterClock: idle() (task 12.1)", () => {
  it("setRunning(false) and dispose call idle() once, after the silent set", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const sk = sink();
    clock.add("a", reader([0.5]).r, sk.s);
    clock.setRunning(true, true, true);
    fc.frame(0);
    expect(sk.state.idle).toBe(0);
    clock.setRunning(false, true, true);
    expect(sk.state.idle).toBe(1);
    expect(sk.order.slice(-2)).toEqual(["set", "idle"]);
    clock.dispose();
    expect(sk.state.idle).toBe(2);
  });

  it("a silent frame while playing and clear() are not idle", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const sk = sink();
    clock.add("a", reader([0]).r, sk.s);
    clock.setRunning(true, true, true);
    fc.frame(0);
    expect(lastOf(sk.calls).db).toBe(Number.NEGATIVE_INFINITY);
    clock.clear("a");
    expect(sk.state.idle).toBe(0);
  });

  it("a sink that failed gets no idle()", () => {
    const fc = frameClock();
    const clock = createMeterClock(fc.deps);
    const sk = sink();
    clock.add("a", { read: () => "unavailable" }, sk.s);
    clock.setRunning(true, true, true);
    fc.frame(0);
    clock.setRunning(false, true, true);
    expect(sk.state.unavailable).toBe(1);
    expect(sk.state.idle).toBe(0);
  });
});
