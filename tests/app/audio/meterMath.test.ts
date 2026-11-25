import { describe, expect, it } from "vitest";
import {
  METER_CLEAR,
  OVER_HOLD_MS,
  barFraction,
  meterClear,
  meterStep,
  peakToDb,
} from "../../../src/app/audio/meterMath.js";
import { formatLevel } from "../../../src/app/audio/deskText.js";

describe("peakToDb", () => {
  it("gives -inf for silence and non-finite input", () => {
    expect(peakToDb(0)).toBe(Number.NEGATIVE_INFINITY);
    expect(peakToDb(-0.5)).toBe(Number.NEGATIVE_INFINITY);
    expect(peakToDb(Number.NaN)).toBe(Number.NEGATIVE_INFINITY);
    expect(formatLevel(peakToDb(0))).toBe("-inf");
  });

  it("is 0 dB at full scale and about -6 dB at half", () => {
    expect(peakToDb(1)).toBe(0);
    expect(peakToDb(0.5)).toBeCloseTo(-6.0206, 3);
  });

  it("shows one decimal in the text", () => {
    expect(formatLevel(peakToDb(1))).toBe("0.0 dB");
    expect(formatLevel(peakToDb(0.5))).toBe("-6.0 dB");
    expect(formatLevel(peakToDb(2))).toBe("6.0 dB");
    expect(formatLevel(peakToDb(0.7))).toBe("-3.1 dB");
  });
});

describe("barFraction", () => {
  it("clamps to 0 at -60 dB and below, and to 1 at +6 dB and above", () => {
    expect(barFraction(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(barFraction(-60)).toBe(0);
    expect(barFraction(-100)).toBe(0);
    expect(barFraction(6)).toBe(1);
    expect(barFraction(20)).toBe(1);
    expect(barFraction(Number.POSITIVE_INFINITY)).toBe(1);
    expect(barFraction(Number.NaN)).toBe(0);
  });

  it("is linear in between", () => {
    expect(barFraction(-27)).toBeCloseTo(0.5, 10);
    expect(barFraction(0)).toBeCloseTo(60 / 66, 10);
  });
});

describe("meterStep", () => {
  it("does not mark over at or below 0 dBFS", () => {
    const s = meterStep(METER_CLEAR, 1, 0);
    expect(s.over).toBe(false);
    expect(s.lastOverMs).toBeNull();
    expect(s.db).toBe(0);
  });

  it("marks over when the peak is above 1", () => {
    const s = meterStep(METER_CLEAR, 1.5, 100);
    expect(s.over).toBe(true);
    expect(s.lastOverMs).toBe(100);
  });

  it("holds the mark for 1000 ms, then drops it", () => {
    expect(OVER_HOLD_MS).toBe(1000);
    let s = meterStep(METER_CLEAR, 2, 500);
    s = meterStep(s, 0.1, 500 + OVER_HOLD_MS);
    expect(s.over).toBe(true);
    s = meterStep(s, 0.1, 500 + OVER_HOLD_MS + 1);
    expect(s.over).toBe(false);
    expect(s.lastOverMs).toBeNull();
    s = meterStep(s, 0.1, 5000);
    expect(s.over).toBe(false);
  });

  it("restarts the hold on a new over peak", () => {
    let s = meterStep(METER_CLEAR, 2, 0);
    s = meterStep(s, 2, 800);
    s = meterStep(s, 0.1, 1700);
    expect(s.over).toBe(true);
  });

  it("keeps the mark on if the clock runs backwards", () => {
    let s = meterStep(METER_CLEAR, 2, 1000);
    s = meterStep(s, 0.1, 900);
    expect(s.over).toBe(true);
  });

  it("reports -inf dB for a silent frame", () => {
    expect(meterStep(METER_CLEAR, 0, 0).db).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe("meterClear", () => {
  it("returns the clear state: -inf, no over mark", () => {
    const s = meterClear();
    expect(s).toEqual({ db: Number.NEGATIVE_INFINITY, over: false, lastOverMs: null });
    expect(s).toBe(METER_CLEAR);
  });

  it("clears an over mark that is still being held", () => {
    const held = meterStep(METER_CLEAR, 3, 100);
    expect(held.over).toBe(true);
    const cleared = meterClear();
    expect(cleared.over).toBe(false);
    // After clearing, a quiet frame inside the old hold window stays clear.
    expect(meterStep(cleared, 0.1, 200).over).toBe(false);
  });
});
