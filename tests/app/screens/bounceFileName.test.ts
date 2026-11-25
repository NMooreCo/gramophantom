import { describe, expect, it } from "vitest";
import { bounceFileName, bounceKind } from "../../../src/app/screens/SeanceTable/bounceFileName";

const record = { artist: "Bessie Smith", title: "Cold in Hand Blues", year: 1925 };

describe("bounceFileName", () => {
  it("carries artist, title and year, and ends in .wav", () => {
    expect(bounceFileName(record, "song")).toBe("Bessie Smith - Cold in Hand Blues - 1925 - song.wav");
  });

  it("uses kind song for the whole song", () => {
    expect(bounceKind("song")).toBe("song");
  });

  it("uses kind scene-a for Scene A", () => {
    expect(bounceKind({ scene: "A" })).toBe("scene-a");
    expect(bounceFileName(record, { scene: "A" })).toBe(
      "Bessie Smith - Cold in Hand Blues - 1925 - scene-a.wav",
    );
  });

  it("cleans unsafe characters in a Scene name", () => {
    const name = bounceFileName(record, { scene: 'a/b\\c:d*e?"f<g>h|i' });
    const base = name.slice(0, -".wav".length);
    expect(base).not.toMatch(/[<>:"/\\|?*]/);
    expect(name.endsWith(".wav")).toBe(true);
    expect(name.startsWith("Bessie Smith - Cold in Hand Blues - 1925 - scene-a")).toBe(true);
  });
});
