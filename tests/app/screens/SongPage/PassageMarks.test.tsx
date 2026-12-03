// better-songs 16.2: Passage marks on a Lane (Requirements 12.1 to 12.4).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { emptyScene } from "../../../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../../../src/app/audio/sceneModel.js";
import { PassageMarks } from "../../../../src/app/screens/SongPage/PassageMarks.js";
import { passageMarks, passageSpan } from "../../../../src/app/screens/SongPage/passageMarkMath.js";
import { scanMarkup } from "../../a11y/scan.js";

function scene(name: string, phrase: { start: number; end: number } | null): SceneSlot {
  return { ...emptyScene(name), phrase: phrase === null ? null : { kind: "voice", ...phrase } };
}

const html = (scenes: SceneSlot[], duration: number, activeScene: number | null = null): string =>
  renderToStaticMarkup(createElement(PassageMarks, { scenes, duration, activeScene }));

describe("passageSpan", () => {
  it("gives the left and width fractions", () => {
    expect(passageSpan(10, 30, 100)).toEqual({ left: 0.1, width: expect.closeTo(0.2, 10) });
  });
  it("clamps at the lane edges", () => {
    expect(passageSpan(-5, 50, 100)).toEqual({ left: 0, width: 0.5 });
    expect(passageSpan(80, 150, 100)).toEqual({ left: 0.8, width: expect.closeTo(0.2, 10) });
    expect(passageSpan(-5, 150, 100)).toEqual({ left: 0, width: 1 });
  });
  it("is null when wholly outside, empty, reversed or the duration is bad", () => {
    expect(passageSpan(120, 150, 100)).toBeNull();
    expect(passageSpan(-20, -5, 100)).toBeNull();
    expect(passageSpan(100, 120, 100)).toBeNull();
    expect(passageSpan(20, 20, 100)).toBeNull();
    expect(passageSpan(30, 20, 100)).toBeNull();
    expect(passageSpan(0, 10, 0)).toBeNull();
    expect(passageSpan(0, 10, Number.NaN)).toBeNull();
    expect(passageSpan(0, Number.POSITIVE_INFINITY, 100)).toBeNull();
  });
  it("property: a span stays inside 0..1", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1e4, max: 1e4, noNaN: true }),
        fc.double({ min: -1e4, max: 1e4, noNaN: true }),
        fc.double({ min: 0.001, max: 1e4, noNaN: true }),
        (a, b, d) => {
          const s = passageSpan(a, b, d);
          if (s === null) return true;
          return s.left >= 0 && s.width > 0 && s.left + s.width <= 1 + 1e-12;
        },
      ),
    );
  });
});

describe("passageMarks", () => {
  it("skips a null slot and a Scene with no phrase, and keeps slot indexes", () => {
    const marks = passageMarks([null, scene("A", null), scene("B", { start: 0, end: 10 })], 100);
    expect(marks).toEqual([{ scene: 2, name: "B", left: 0, width: 0.1 }]);
  });
  it("skips an empty phrase and one outside the lane", () => {
    expect(passageMarks([scene("A", { start: 5, end: 5 }), scene("B", { start: 200, end: 300 })], 100)).toEqual([]);
  });
});

describe("PassageMarks", () => {
  it("draws one labelled mark at the right left and width", () => {
    const out = html([scene("Verse", { start: 10, end: 30 })], 100);
    expect(out.match(/class="pm-band"/g)).toHaveLength(1);
    expect(out).toContain("left:10%");
    expect(out).toContain("width:20%");
    expect(out).toContain('<span class="pm-label">A</span>');
  });
  it("clamps a phrase that runs past the lane edges", () => {
    const out = html([scene("Wide", { start: -10, end: 500 })], 100);
    expect(out).toContain("left:0%");
    expect(out).toContain("width:100%");
  });
  it("draws none for an outside or empty phrase, and renders nothing", () => {
    expect(html([scene("A", { start: 200, end: 300 })], 100)).toBe("");
    expect(html([scene("A", { start: 5, end: 5 })], 100)).toBe("");
  });
  it("draws none and throws nothing for no phrase or a null slot", () => {
    expect(() => html([null, scene("A", null)], 100)).not.toThrow();
    expect(html([null, scene("A", null)], 100)).toBe("");
    expect(html([], 100)).toBe("");
    expect(html([scene("A", { start: 0, end: 10 })], 0)).toBe("");
  });
  it("marks the playing Scene in the band and the hidden list only", () => {
    const out = html([scene("Verse", { start: 0, end: 10 }), scene("Chorus", { start: 20, end: 40 })], 100, 1);
    expect(out).toContain("<li>Chorus (playing)</li>");
    expect(out).toContain("<li>Verse</li>");
    expect(out.match(/data-active="true"/g)).toHaveLength(1);
    expect(out.match(/data-active="false"/g)).toHaveLength(1);
    expect(out.indexOf('data-active="true"')).toBeGreaterThan(out.indexOf('data-active="false"'));
    expect(out).not.toContain("Verse (playing)");
  });
  it("marks nothing as playing when activeScene is null", () => {
    const out = html([scene("Verse", { start: 0, end: 10 })], 100, null);
    expect(out).not.toContain("(playing)");
    expect(out).not.toContain('data-active="true"');
  });
  it("labels each band with its Scene letter and keeps the full name in the hidden list (song-timing)", () => {
    const out = html([scene("Bridge", { start: 0, end: 10 })], 100);
    expect(out).toContain('<span class="pm-label">A</span>');
    expect(out).toContain("<li>Bridge</li>");
    const four = html(
      ["Intro", "Verse", "Chorus", "Break"].map((n, i) => scene(n, { start: i * 10, end: i * 10 + 5 })),
      100,
      2,
    );
    expect([...four.matchAll(/<span class="pm-label">([^<]*)<\/span>/g)].map((m) => m[1])).toEqual(["A", "B", "C", "D"]);
    expect([...four.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1])).toEqual(["Intro", "Verse", "Chorus (playing)", "Break"]);
    expect(four).not.toMatch(/pm-label">(?:Intro|Verse|Chorus|Break)/);
  });
  it("keeps the drawn bands out of the way: aria-hidden, and the names list is the accessible path", () => {
    const out = html([scene("Verse", { start: 0, end: 10 })], 100);
    expect(out).toContain('<div class="pm-bands" aria-hidden="true">');
    expect(out).toContain('<ul class="pm-names">');
    expect(out).not.toMatch(/<ul class="pm-names"[^>]*aria-hidden/);
  });
  it("styles the layer and the bands as pointer-transparent", () => {
    const css = readFileSync("src/app/screens/SongPage/songpage.css", "utf8");
    for (const sel of [".pm-layer", ".pm-bands"]) {
      const block = new RegExp(`${sel.replace(".", "\\.")}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
      expect(block, sel).toMatch(/pointer-events:\s*none/);
    }
  });
  it("passes the accessibility scan", () => {
    const out = html([scene("Verse", { start: 0, end: 10 }), scene("Chorus", { start: 20, end: 40 })], 100, 0);
    expect(scanMarkup(out)).toEqual([]);
  });
});
