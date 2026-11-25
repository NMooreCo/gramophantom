import { describe, expect, it } from "vitest";
import {
  MAX_SECTIONS,
  MAX_TOTAL_BARS,
  addSection,
  moveSection,
  positionToSection,
  removeSection,
  resizeSection,
  timelineOf,
  type Song,
} from "../../../src/app/audio/songTimeline";

const song: Song = [
  { sceneIndex: 0, bars: 4 },
  { sceneIndex: 1, bars: 8 },
  { sceneIndex: 2, bars: 2 },
];

describe("addSection", () => {
  it("appends a Section", () => {
    const r = addSection(song, 3, 4);
    expect(r).toEqual({ ok: true, song: [...song, { sceneIndex: 3, bars: 4 }] });
  });

  it("refuses a length outside 1..64 or not whole", () => {
    for (const bars of [0, 65, -1, 1.5, Number.NaN]) {
      expect(addSection(song, 0, bars)).toEqual({ ok: false, reason: "bad-length" });
    }
  });

  it("accepts the length limits 1 and 64", () => {
    expect(addSection([], 0, 1).ok).toBe(true);
    expect(addSection([], 0, 64).ok).toBe(true);
  });

  it("refuses a 65th Section", () => {
    const full: Song = Array.from({ length: MAX_SECTIONS }, () => ({ sceneIndex: 0, bars: 1 }));
    expect(addSection(full, 0, 1)).toEqual({ ok: false, reason: "too-many-sections" });
  });

  it("refuses to pass 256 Bars and allows exactly 256", () => {
    const big: Song = [64, 64, 64].map((bars) => ({ sceneIndex: 0, bars }));
    expect(addSection(big, 0, 64).ok).toBe(true);
    const full: Song = [64, 64, 64, 63].map((bars) => ({ sceneIndex: 0, bars }));
    expect(addSection(full, 0, 2)).toEqual({ ok: false, reason: "too-many-bars" });
    expect(addSection(full, 0, 1).ok).toBe(true);
    expect(MAX_TOTAL_BARS).toBe(256);
  });
});

describe("removeSection", () => {
  it("removes the Section at an index", () => {
    expect(removeSection(song, 1)).toEqual([song[0], song[2]]);
  });

  it("returns the song unchanged for a bad index", () => {
    expect(removeSection(song, 3)).toBe(song);
    expect(removeSection(song, -1)).toBe(song);
  });
});

describe("moveSection", () => {
  it("moves a Section to a new position and changes no length", () => {
    const moved = moveSection(song, 0, 2);
    expect(moved.map((s) => s.sceneIndex)).toEqual([1, 2, 0]);
    expect(moved.map((s) => s.bars).sort()).toEqual(song.map((s) => s.bars).sort());
  });

  it("returns the song unchanged for a bad or same index", () => {
    expect(moveSection(song, 1, 1)).toBe(song);
    expect(moveSection(song, 0, 3)).toBe(song);
    expect(moveSection(song, -1, 0)).toBe(song);
  });
});

describe("resizeSection", () => {
  it("changes one Section's length", () => {
    expect(resizeSection(song, 1, 16)).toEqual({
      ok: true,
      song: [song[0], { sceneIndex: 1, bars: 16 }, song[2]],
    });
  });

  it("refuses a bad length", () => {
    expect(resizeSection(song, 0, 0)).toEqual({ ok: false, reason: "bad-length" });
    expect(resizeSection(song, 0, 65)).toEqual({ ok: false, reason: "bad-length" });
  });

  it("refuses growth past 256 Bars", () => {
    const near: Song = [64, 64, 64, 60].map((bars) => ({ sceneIndex: 0, bars }));
    expect(resizeSection(near, 3, 64)).toMatchObject({ ok: true });
    const full: Song = [64, 64, 64, 32, 32].map((bars) => ({ sceneIndex: 0, bars }));
    expect(resizeSection(full, 3, 33)).toEqual({ ok: false, reason: "too-many-bars" });
    expect(resizeSection(full, 3, 32)).toMatchObject({ ok: true });
  });

  it("returns the song unchanged for a missing Section", () => {
    expect(resizeSection(song, 9, 4)).toEqual({ ok: true, song });
  });
});

describe("timelineOf and positionToSection", () => {
  it("lays Sections end to end", () => {
    expect(timelineOf(song)).toEqual({
      sections: [
        { start: 0, end: 4 },
        { start: 4, end: 12 },
        { start: 12, end: 14 },
      ],
      totalBars: 14,
    });
    expect(timelineOf([])).toEqual({ sections: [], totalBars: 0 });
  });

  it("maps a position to one Section and an offset", () => {
    expect(positionToSection(song, 0)).toEqual({ index: 0, offsetBars: 0 });
    expect(positionToSection(song, 3.5)).toEqual({ index: 0, offsetBars: 3.5 });
    expect(positionToSection(song, 4)).toEqual({ index: 1, offsetBars: 0 });
    expect(positionToSection(song, 13.9)?.index).toBe(2);
  });

  it("returns null at or past the end, below 0, or non-finite", () => {
    expect(positionToSection(song, 14)).toBeNull();
    expect(positionToSection(song, -0.1)).toBeNull();
    expect(positionToSection(song, Number.NaN)).toBeNull();
    expect(positionToSection([], 0)).toBeNull();
  });
});
