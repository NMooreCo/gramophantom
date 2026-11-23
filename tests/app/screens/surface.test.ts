import { describe, expect, it } from "vitest";
import { keyToPhraseEvent, pointerToRawTime, pointerToTime, seconds3 } from "../../../src/app/audio/surface";
import { playheadTransform } from "../../../src/app/screens/SeanceTable/PlayheadOverlay";

describe("pointerToTime", () => {
  it("maps x across the column and clamps to the track", () => {
    expect(pointerToTime(150, 100, 200, 10)).toBeCloseTo(2.5);
    expect(pointerToTime(0, 100, 200, 10)).toBe(0);
    expect(pointerToTime(900, 100, 200, 10)).toBe(10);
  });
  it("leaves the raw time unclamped and survives a bad width", () => {
    expect(pointerToRawTime(500, 100, 200, 10)).toBeCloseTo(20);
    expect(pointerToTime(150, 100, 0, 10)).toBe(0);
    expect(pointerToTime(Number.NaN, 100, 200, 10)).toBe(0);
  });
});

describe("keyToPhraseEvent", () => {
  const k = (key: string, shiftKey = false, altKey = false) => ({ key, shiftKey, altKey });
  it("maps the nudge keys", () => {
    expect(keyToPhraseEvent(k("ArrowLeft"), 0, 9)).toEqual({ type: "nudge", mode: "move", delta: -0.01, duration: 9 });
    expect(keyToPhraseEvent(k("ArrowRight", true), 0, 9)).toEqual({ type: "nudge", mode: "move", delta: 0.1, duration: 9 });
    expect(keyToPhraseEvent(k("ArrowLeft", false, true), 0, 9)).toMatchObject({ mode: "start", delta: -0.01 });
    expect(keyToPhraseEvent(k("ArrowRight", true, true), 0, 9)).toMatchObject({ mode: "end", delta: 0.01 });
  });
  it("sets the edges at the Playhead and ignores other keys", () => {
    expect(keyToPhraseEvent(k("["), 1.5, 9)).toEqual({ type: "bracket", edge: "start", at: 1.5, duration: 9 });
    expect(keyToPhraseEvent(k("]"), 1.5, 9)).toEqual({ type: "bracket", edge: "end", at: 1.5, duration: 9 });
    expect(keyToPhraseEvent(k("a"), 0, 9)).toBeNull();
  });
});

describe("readout and playhead transform", () => {
  it("formats to 3 decimals", () => {
    expect(seconds3(1.23456)).toBe("1.235");
    expect(seconds3(Number.NaN)).toBe("0.000");
  });
  it("places the line by fraction and clamps", () => {
    expect(playheadTransform(5, 10)).toBe("translateX(50%)");
    expect(playheadTransform(20, 10)).toBe("translateX(100%)");
    expect(playheadTransform(1, 0)).toBe("translateX(0%)");
  });
});
