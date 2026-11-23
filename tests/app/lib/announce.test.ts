import { describe, expect, it } from "vitest";
import { SILENT, announce, shouldSpeak } from "../../../src/app/lib/announce.js";

describe("announce", () => {
  it("starts silent", () => {
    expect(SILENT).toEqual({ seq: 0, message: "" });
    expect(shouldSpeak(SILENT, SILENT)).toBe(false);
  });

  it("speaks a new message once", () => {
    const next = announce(SILENT, "3 records");
    expect(next).toEqual({ seq: 1, message: "3 records" });
    expect(shouldSpeak(SILENT, next)).toBe(true);
    expect(shouldSpeak(next, next)).toBe(false);
  });

  it("speaks a repeated identical message again after a change in sequence", () => {
    const a = announce(SILENT, "No records");
    const b = announce(a, "No records");
    expect(b.seq).toBe(2);
    expect(shouldSpeak(a, b)).toBe(true);
  });

  it("ignores an empty message", () => {
    const a = announce(SILENT, "hello");
    expect(announce(a, "")).toBe(a);
    expect(shouldSpeak(a, announce(a, ""))).toBe(false);
  });
});
