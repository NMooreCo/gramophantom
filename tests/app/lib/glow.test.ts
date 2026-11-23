import { describe, expect, it } from "vitest";
import { FIXED_INSTRUMENTS, glowToken } from "../../../src/app/lib/glow.js";

describe("glowToken", () => {
  it("maps voice, band and reference", () => {
    expect(glowToken("voice")).toBe("glow-voice");
    expect(glowToken("band")).toBe("glow-band");
    expect(glowToken("reference")).toBe("glow-reference");
    expect(glowToken("original")).toBe("glow-reference");
  });

  it("gives each fixed instrument its own token", () => {
    const tokens = FIXED_INSTRUMENTS.map((n) => glowToken(`instrument-${n}`));
    expect(tokens[0]).toBe("glow-instrument-piano");
    expect(new Set(tokens).size).toBe(FIXED_INSTRUMENTS.length);
  });

  it("sends other instruments to a stable fallback token", () => {
    const t = glowToken("instrument-theremin");
    expect(t).toMatch(/^glow-fallback-[0-7]$/);
    expect(glowToken("instrument-theremin")).toBe(t);
  });

  it("never throws on odd input", () => {
    expect(glowToken("")).toBe("glow-fallback-0");
    expect(glowToken(undefined as unknown as string)).toBe("glow-fallback-0");
    expect(glowToken(42 as unknown as string)).toBe("glow-fallback-0");
    expect(glowToken("instrument-")).toMatch(/^glow-fallback-[0-7]$/);
    expect(glowToken("mystery")).toMatch(/^glow-fallback-[0-7]$/);
  });
});
