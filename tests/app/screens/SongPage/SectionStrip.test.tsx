// better-songs 15.2: the Song_Page's Section_Strip, one test per criterion 11.1 to 11.11.
// Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SectionStrip } from "../../../../src/app/screens/SongPage/SectionStrip.js";
import { sectionAnnouncement } from "../../../../src/app/screens/SongPage/sectionStripText.js";
import type { SectionCell } from "../../../../src/app/screens/SongPage/sectionStripText.js";
import { scanMarkup } from "../../a11y/scan.js";

const cell = (over: Partial<SectionCell> = {}): SectionCell => ({
  number: 1,
  sceneName: "Verse",
  barsText: "8 bars",
  spirits: ["voice", "band"],
  hasDrums: true,
  missingScene: false,
  ...over,
});

const html = (cells: readonly SectionCell[], playingIndex: number | null = null): string =>
  renderToStaticMarkup(createElement(SectionStrip, { cells, playingIndex }));

const items = (h: string): string[] => [...h.matchAll(/<li\b[^>]*>[\s\S]*?<\/li>/g)].map((m) => m[0]);
const text = (h: string): string => h.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

const three = [
  cell({ number: 1, sceneName: "Intro", barsText: "4 bars", spirits: ["band"], hasDrums: false }),
  cell({ number: 2, sceneName: "Verse" }),
  cell({ number: 3, sceneName: "Chorus", barsText: "1 bar", spirits: ["voice"], hasDrums: true }),
];

describe("SectionStrip", () => {
  it("11.1 shows one cell per Section, in song order", () => {
    const li = items(html(three));
    expect(li).toHaveLength(3);
    expect(li.map((l) => /sstrip-name">([^<]*)</.exec(l)![1])).toEqual(["Intro", "Verse", "Chorus"]);
    expect(li.map((l) => /sstrip-num">([^<]*)</.exec(l)![1])).toEqual(["1", "2", "3"]);
  });

  it("11.2 a cell shows its number and its Scene's name", () => {
    const li = items(html([cell({ number: 2, sceneName: "Bridge" })]))[0]!;
    expect(li).toContain('sstrip-num">2<');
    expect(li).toContain('sstrip-name">Bridge<');
  });

  it("11.3 a cell shows its length in bars", () => {
    const h = html([cell({ barsText: "8 bars" }), cell({ number: 2, barsText: "1 bar" })]);
    expect(h).toContain('sstrip-bars">8 bars<');
    expect(h).toContain('sstrip-bars">1 bar<');
  });

  it("11.4 a cell lists the sounding spirits as text, with drums", () => {
    const li = items(html([cell({ spirits: ["voice", "piano"], hasDrums: true })]))[0]!;
    expect(li).toContain('sstrip-spirits">voice, piano, drums<');
  });

  it("11.5 drums are named only when they sound", () => {
    const li = items(html([cell({ spirits: ["band"], hasDrums: false })]))[0]!;
    expect(li).toContain('sstrip-spirits">band<');
    expect(li).not.toContain("drums");
  });

  it("11.6 the playing Section is marked aria-current and the others are not", () => {
    const li = items(html(three, 1));
    expect(li.map((l) => l.includes('aria-current="true"'))).toEqual([false, true, false]);
    expect(li[1]).toContain("sstrip-playing");
    expect(html(three, 1).match(/aria-current/g)).toHaveLength(1);
  });

  it("11.7 the mark is removed when playback stops (playingIndex null)", () => {
    const h = html(three, null);
    expect(h).not.toContain("aria-current");
    expect(h).not.toContain("sstrip-playing");
  });

  it("11.8 a song with no sections says so", () => {
    const h = html([]);
    expect(text(h)).toBe("This song has no sections yet.");
    expect(h).not.toContain("<ol");
  });

  it("11.9 a Section whose Scene is missing reads \"empty scene\" in the withheld style", () => {
    const li = items(html([cell({ missingScene: true, sceneName: "", spirits: [], hasDrums: false })]))[0]!;
    expect(li).toContain("sstrip-missing");
    expect(li).toContain('sstrip-name">empty scene<');
    expect(li).not.toContain("sstrip-spirits");
    const css = readFileSync("src/app/screens/SongPage/songpage.css", "utf8");
    expect(/\.sstrip-missing\s*\{[^}]*--withheld-edge/.test(css)).toBe(true);
  });

  it("11.10 has no interactive control", () => {
    const h = html(three, 0) + html([cell({ missingScene: true })]) + html([]);
    expect(h).not.toMatch(/<(button|input|select|textarea|a)[\s>]/);
    expect(h).not.toMatch(/\b(tabindex|onclick|role="(button|link|tab|checkbox|switch)")/i);
    expect(scanMarkup(html(three, 0))).toEqual([]);
  });

  it("11.10 the list has an accessible name", () => {
    expect(html(three)).toContain('<ol class="sstrip" aria-label="Song sections">');
  });

  it("11.11 the SectionStrip block of songpage.css holds no colour literal", () => {
    const css = readFileSync("src/app/screens/SongPage/songpage.css", "utf8");
    const start = css.indexOf("/* ===== SectionStrip");
    const end = css.indexOf("/* ===== PassageMarks");
    expect(start).toBeGreaterThanOrEqual(0);
    const block = (end > start ? css.slice(start, end) : css.slice(start)).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(block).toContain(".sstrip-cell");
    expect(block).not.toMatch(/#[0-9a-f]{3,8}(?![\w-])/i);
    expect(block).not.toMatch(/(?<![\w-])(rgba?|hsla?|oklch|oklab|lch|lab|hwb|color-mix|color)\(/i);
    expect(block).not.toMatch(/(?<![\w#.-])(white|black|red|green|blue|gold|brown|tomato|gray|grey|orange|yellow|purple|pink)(?![\w-])/i);
  });
  it("13.6 a polite live region names the playing Section once per Section", () => {
    const region = (h: string) => /<p class="visually-hidden sstrip-live" aria-live="polite" aria-atomic="true">([^<]*)<\/p>/.exec(h);
    expect(region(html(three, null))![1]).toBe("");
    expect(region(html(three, 2))![1]).toBe("Section 3 of 3: Chorus, 1 bar");
    expect(html(three, 1)).toBe(html(three, 1));
    expect(region(html(three, 1))![1]).toBe("Section 2 of 3: Verse, 8 bars");
    expect(region(html([cell({ missingScene: true })], 0))![1]).toBe("Section 1 of 1: empty scene, 8 bars");
    expect(sectionAnnouncement(three, 9)).toBe("");
  });});
