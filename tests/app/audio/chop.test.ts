import { describe, expect, it } from "vitest";
import {
  PAD_KEYS,
  frameRanges,
  isTextEntry,
  padKeyAction,
  sliceSelection,
  validatePhrase,
} from "../../../src/app/audio/chop.js";

describe("validatePhrase", () => {
  it("refuses 0.079 s", () => {
    expect(validatePhrase({ start: 0, end: 0.079 })).toEqual({ ok: false, reason: "too-short" });
  });
  it("accepts 0.08 s", () => {
    expect(validatePhrase({ start: 0, end: 0.08 })).toEqual({ ok: true });
  });
  it("accepts 0.0800000001 s", () => {
    expect(validatePhrase({ start: 0, end: 0.0800000001 })).toEqual({ ok: true });
  });
  it("accepts start 599.92 with end 600 despite float error", () => {
    expect(validatePhrase({ start: 599.92, end: 600 })).toEqual({ ok: true });
  });
  it("rejects negative, reversed and non-finite selections as invalid", () => {
    expect(validatePhrase({ start: -1, end: 1 })).toEqual({ ok: false, reason: "invalid" });
    expect(validatePhrase({ start: 2, end: 1 })).toEqual({ ok: false, reason: "invalid" });
    expect(validatePhrase({ start: 0, end: Number.NaN })).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("padKeyAction", () => {
  const base = { key: "a", repeat: false, typing: false, ctrl: false, alt: false, meta: false };
  it("plays the pad for each key, lower and upper case", () => {
    PAD_KEYS.forEach((k, i) => {
      expect(padKeyAction({ ...base, key: k.toLowerCase() })).toEqual({ type: "play", pad: i });
      expect(padKeyAction({ ...base, key: k })).toEqual({ type: "play", pad: i });
    });
  });
  it("ignores repeats, typing, ctrl, alt and meta", () => {
    for (const flag of ["repeat", "typing", "ctrl", "alt", "meta"] as const) {
      expect(padKeyAction({ ...base, [flag]: true })).toEqual({ type: "ignore" });
    }
  });
  it("ignores Q and other keys", () => {
    expect(padKeyAction({ ...base, key: "Q" })).toEqual({ type: "ignore" });
    expect(padKeyAction({ ...base, key: "q" })).toEqual({ type: "ignore" });
  });
});

describe("isTextEntry", () => {
  it("is true for text input, textarea, select and contenteditable", () => {
    expect(isTextEntry({ tagName: "INPUT", type: "text", isContentEditable: false })).toBe(true);
    expect(isTextEntry({ tagName: "TEXTAREA", isContentEditable: false })).toBe(true);
    expect(isTextEntry({ tagName: "SELECT", isContentEditable: false })).toBe(true);
    expect(isTextEntry({ tagName: "DIV", isContentEditable: true })).toBe(true);
  });
  it("is false for a checkbox and a plain element", () => {
    expect(isTextEntry({ tagName: "INPUT", type: "checkbox", isContentEditable: false })).toBe(false);
    expect(isTextEntry({ tagName: "DIV", isContentEditable: false })).toBe(false);
  });
});

describe("frameRanges", () => {
  const cases: [number, number, number][] = [
    [0.71, 44100, 3.3],
    [1, 48000, 1.25],
    [1.41, 44100, 0.9],
    [1.0, 22050, 2],
  ];
  it.each(cases)("is contiguous at rate %s, sample rate %s", (rate, sampleRate, length) => {
    const start = 12.345;
    const slices = sliceSelection({ start, end: start + length });
    const ranges = frameRanges(slices, start, rate, sampleRate);
    expect(ranges).toHaveLength(8);
    expect(ranges[0]!.startFrame).toBe(0);
    for (let i = 1; i < 8; i++) expect(ranges[i]!.startFrame).toBe(ranges[i - 1]!.endFrame);
    expect(ranges[7]!.endFrame).toBe(Math.round((length / rate) * sampleRate));
  });
  it.each(cases)("slice length is within one frame of round(length / rate * sampleRate) at rate %s", (rate, sampleRate, length) => {
    const start = 12.345;
    const slices = sliceSelection({ start, end: start + length });
    const ranges = frameRanges(slices, start, rate, sampleRate);
    slices.forEach((s, i) => {
      const expected = Math.round(((s.end - s.start) / rate) * sampleRate);
      const got = ranges[i]!.endFrame - ranges[i]!.startFrame;
      expect(Math.abs(got - expected)).toBeLessThanOrEqual(1);
    });
  });
});
