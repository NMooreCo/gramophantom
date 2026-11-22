import { describe, expect, it } from "vitest";
import {
  describeLock,
  lockFor,
  normalizeStemTempo,
  parseSessionTempo,
} from "../../../src/app/audio/tempo";

describe("normalizeStemTempo", () => {
  it("returns null for unusable values", () => {
    for (const x of [undefined, null, 0, -1, -120, NaN, Infinity, -Infinity, "120"]) {
      expect(normalizeStemTempo(x)).toBeNull();
    }
  });

  it("returns finite positive numbers unchanged", () => {
    expect(normalizeStemTempo(120)).toBe(120);
    expect(normalizeStemTempo(5e-324)).toBe(5e-324);
  });

  it("makes lockFor null when the ratio overflows", () => {
    expect(lockFor(5e-324, 90)).toBeNull();
  });
});

describe("lockFor", () => {
  it("does not fold 120 BPM at session 120", () => {
    const lock = lockFor(120, 120);
    expect(lock).toMatchObject({ k: 0, fold: "none", rate: 1, foldedTempo: 120 });
  });

  it("doubles 80 BPM at session 160", () => {
    const lock = lockFor(80, 160);
    expect(lock).toMatchObject({ k: 1, fold: "double time", foldedTempo: 160, rate: 1 });
  });

  it("halves 240 BPM at session 90", () => {
    const lock = lockFor(240, 90);
    expect(lock).toMatchObject({ k: -1, fold: "half time", foldedTempo: 120, rate: 0.75 });
  });

  it("recomputes from the stem's own tempo after a session change", () => {
    const a = lockFor(100, 100);
    const b = lockFor(100, 180);
    const c = lockFor(100, 100);
    expect(a?.stemTempo).toBe(100);
    expect(b?.stemTempo).toBe(100);
    expect(b?.fold).toBe("double time");
    expect(b?.foldedTempo).toBe(200);
    expect(c).toEqual(a);
  });

  it("returns null for a missing stem tempo or a bad session tempo", () => {
    expect(lockFor(undefined, 90)).toBeNull();
    expect(lockFor(100, 0)).toBeNull();
    expect(lockFor(100, NaN)).toBeNull();
  });
});

describe("describeLock", () => {
  it("describes no fold", () => {
    const lock = lockFor(120, 120)!;
    expect(describeLock(lock, 120)).toEqual({
      tempo: "120 BPM",
      rate: "Stretch 1.000, Session 120 BPM",
    });
  });

  it("describes double time", () => {
    const lock = lockFor(80, 160)!;
    expect(describeLock(lock, 160)).toEqual({
      tempo: "80 \u2192 160 BPM, double time",
      rate: "Stretch 1.000, Session 160 BPM",
    });
  });

  it("describes half time", () => {
    const lock = lockFor(240, 90)!;
    expect(describeLock(lock, 90)).toEqual({
      tempo: "240 \u2192 120 BPM, half time",
      rate: "Stretch 0.750, Session 90 BPM",
    });
  });
});

describe("parseSessionTempo", () => {
  it.each([
    ["59.5", 60, false],
    ["100.5", 101, false],
    ["180.4", 180, false],
    ["180.5", 180, true],
    ["-5", 60, true],
    [" 75 ", 75, false],
  ])("parses %j", (input, value, clamped) => {
    expect(parseSessionTempo(input)).toEqual({ ok: true, value, clamped });
  });

  it.each(["", "abc", "1e3", "0x10"])("rejects %j", (input) => {
    expect(parseSessionTempo(input)).toEqual({ ok: false });
  });
});
