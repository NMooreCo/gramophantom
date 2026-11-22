import { describe, expect, it } from "vitest";
import { exportFileName } from "../../../src/app/lib/fileName";

const base = { artist: "Duke Band", title: "Blue Room", year: "1925", kind: "voice-dust" };

describe("exportFileName", () => {
  it("joins artist, title, year and kind with the extension", () => {
    expect(exportFileName(base, ".wav")).toBe("Duke Band - Blue Room - 1925 - voice-dust.wav");
  });

  it("uses .txt for the provenance file", () => {
    const name = exportFileName({ ...base, kind: "provenance" }, ".txt");
    expect(name.endsWith(" - provenance.txt")).toBe(true);
  });

  it("keeps year, kind and extension while artist and title shrink", () => {
    const name = exportFileName(
      { artist: "A".repeat(300), title: "T".repeat(300), year: "1925", kind: "band-clean" },
      ".wav",
    );
    expect(name.length).toBeLessThanOrEqual(120);
    expect(name.endsWith(" - 1925 - band-clean.wav")).toBe(true);
    expect(name.startsWith("A")).toBe(true);
    expect(name).toContain(" - T");
  });

  it("does not split an emoji when truncating", () => {
    const name = exportFileName(
      { artist: "🎺".repeat(100), title: "🎷".repeat(100), year: "1925", kind: "voice" },
      ".wav",
    );
    expect(name.length).toBeLessThanOrEqual(120);
    expect(name).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(name).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    expect(name.endsWith(" - 1925 - voice.wav")).toBe(true);
  });

  it("prefixes an underscore when the artist is a reserved device name", () => {
    const name = exportFileName({ ...base, artist: "CON.x" }, ".wav");
    expect(name.startsWith("_CON.x - ")).toBe(true);
  });

  it("uses fallbacks for empty parts", () => {
    const name = exportFileName({ artist: "", title: "  ", year: "...", kind: "" }, ".wav");
    expect(name).toBe("Unknown artist - Untitled - undated - stem.wav");
  });

  it("replaces path separators and reserved characters", () => {
    const name = exportFileName({ ...base, title: 'a/b\\c:d*e?f"g<h>i|j' }, ".wav");
    expect(name).not.toMatch(/[<>:"/\\|?*]/);
  });
});
