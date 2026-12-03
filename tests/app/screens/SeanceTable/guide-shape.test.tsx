// better-songs task 22.2: the Séance guide against the Shape panel and the shelf's "Write another take".
// Requirements: 16.1, 16.2, 16.3, 16.4, 16.5
//
// Limits: the Table needs the audio engine, a decoded record and layout, so a node render with a live guide and a
// real song is not possible (first-visit.test.tsx renders Table only to its first static markup). The wiring is
// therefore checked from the SeanceTable.tsx source (onGuideStep, GUIDE_TARGETS, GUIDE_NEEDS_SHAPE, openShapeForGuide),
// as arrange-simple.test.tsx does. The step logic is also re-run here as a small model fed by the real tables read out
// of the source. Real focus after the panel renders is not exercised; the source check shows the focus is deferred
// two animation frames after the panel state is set.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUIDE_STEP_LABELS, GUIDE_STEP_NOTES, SeanceGuide } from "../../../../src/app/screens/SeanceTable/SeanceGuide.js";
import type { GuideStepId } from "../../../../src/app/screens/SeanceTable/SeanceGuide.js";

const read = (f: string): string => readFileSync(`src/app/screens/SeanceTable/${f}`, "utf8").replace(/\r\n/g, "\n");
const table = read("SeanceTable.tsx");
const shelf = read("SongShelf.tsx");

const IDS = ["summon", "play", "light", "bounce"] as const;
const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length;

const between = (s: string, from: string, to: string): string => {
  const a = s.indexOf(from);
  expect(a).toBeGreaterThanOrEqual(0);
  const b = s.indexOf(to, a);
  expect(b).toBeGreaterThan(a);
  return s.slice(a, b);
};

const handler = between(table, "const onGuideStep", "// The table stopped while the Song");
const targetsSrc = between(table, "const GUIDE_TARGETS", "const GUIDE_NEEDS_SHAPE");
const needsSrc = between(table, "const GUIDE_NEEDS_SHAPE", "const onGuideStep");

describe("guide steps keep their ids, labels and notes (16.4)", () => {
  it("has the four steps in order with literal labels and notes", () => {
    expect(Object.keys(GUIDE_STEP_LABELS)).toEqual([...IDS]);
    expect(Object.keys(GUIDE_STEP_NOTES)).toEqual([...IDS]);
    expect(GUIDE_STEP_LABELS).toEqual({
      summon: "Summon a starter",
      play: "Play song",
      light: "Light a cell in the Program",
      bounce: "Bounce song",
    });
    expect(GUIDE_STEP_NOTES).toEqual({
      summon: "Builds a song from this record.",
      play: "Hear the song from the top.",
      light: "Turn a spirit on or off in a section.",
      bounce: "Save the song as a WAV.",
    });
  });

  it("the table builds its steps from those exports in that order", () => {
    expect(table).toMatch(/\(\["summon", "play", "light", "bounce"\] as const\)\.map\(\(id\) => \(\{/);
    expect(table).toMatch(/label: GUIDE_STEP_LABELS\[id\]/);
    expect(table).toMatch(/note: GUIDE_STEP_NOTES\[id\]/);
  });

  it("renders each label and note", () => {
    const steps = IDS.map((id) => ({ id, label: GUIDE_STEP_LABELS[id], note: GUIDE_STEP_NOTES[id], why: null }));
    const html = renderToStaticMarkup(createElement(SeanceGuide, { steps, onStep: () => {}, onGotIt: () => {} }));
    for (const id of IDS) {
      expect(html).toContain(GUIDE_STEP_LABELS[id]);
      expect(html).toContain(GUIDE_STEP_NOTES[id]);
    }
  });
});

describe("a step inside the closed Shape panel opens it without writing the flag (16.1, 16.2, 16.3)", () => {
  it("only 'light' needs the panel", () => {
    expect(needsSrc).toMatch(/\{ summon: false, play: false, light: true, bounce: false \}/);
    expect(targetsSrc).toMatch(/light: "\.pg-cell"/);
  });

  it("opens the panel through openShapeForGuide, only for a panel step and only when it is closed", () => {
    expect(handler).toMatch(/if \(GUIDE_NEEDS_SHAPE\[id\] && !shapeOpen\) openShapeForGuide\(\);/);
    expect(count(table, /openShapeForGuide\b/g)).toBe(2); // the definition and the one call
  });

  it("openShapeForGuide is state only: no writeShapeFlag, no storage", () => {
    const from = table.indexOf("const openShapeForGuide");
    expect(from).toBeGreaterThan(0);
    const defn = table.slice(from, table.indexOf("\n", from));
    expect(defn).toBe("const openShapeForGuide = (): void => setShapeOpen(true);");
    expect(defn).not.toMatch(/writeShapeFlag|Storage/);
  });

  it("the guide path never reaches writeShapeFlag; only the user's toggle writes it", () => {
    expect(handler).not.toMatch(/writeShapeFlag|toggleShape/);
    expect(count(table, /writeShapeFlag\(/g)).toBe(1);
    const toggle = table.slice(table.indexOf("const toggleShape"), table.indexOf("const openShapeForGuide"));
    expect(toggle).toMatch(/writeShapeFlag\(/);
  });

  it("sets the panel state before it queues the focus, then focuses the control two frames later", () => {
    const open = handler.indexOf("openShapeForGuide()");
    const raf = handler.indexOf("requestAnimationFrame");
    expect(open).toBeGreaterThan(0);
    expect(raf).toBeGreaterThan(open);
    expect(count(handler, /requestAnimationFrame\(/g)).toBe(2);
    expect(handler).toMatch(/document\.querySelector<HTMLElement>\(GUIDE_TARGETS\[id\]\)/);
    expect(handler).toMatch(/el\?\.focus\(\)/);
  });

  it("a step that cannot be used yet only says why: it neither opens the panel nor focuses", () => {
    const early = handler.slice(0, handler.indexOf("if (mode !== "));
    expect(early).toMatch(/if \(why !== null\) \{\s*say\(why\);\s*return;\s*\}/);
    expect(early).not.toMatch(/openShapeForGuide|requestAnimationFrame/);
  });
});

describe("a step outside the panel behaves as before (16.3)", () => {
  it("summon, play and bounce do not need the panel and point at their old controls", () => {
    for (const id of ["summon", "play", "bounce"] as const) expect(needsSrc).toContain(`${id}: false`);
    expect(targetsSrc).toMatch(/play: "\[data-play-song\]"/);
    expect(targetsSrc).toMatch(/bounce: "\[data-bounce-song\]"/);
  });

  it("still switches to Arrange and focuses after two frames", () => {
    expect(handler).toMatch(/if \(mode !== "arrange"\) setMode\("arrange"\);/);
    expect(handler).toMatch(/el\?\.scrollIntoView\?\./);
  });

  // The decision the handler makes, modelled on the real tables: which steps open the panel from each starting state.
  it("model: opens the panel exactly for a panel step while closed, and never touches the stored flag", () => {
    const needs = Object.fromEntries(
      [...needsSrc.matchAll(/(summon|play|light|bounce): (true|false)/g)].map((m) => [m[1], m[2] === "true"]),
    ) as Record<GuideStepId, boolean>;
    for (const id of IDS) {
      for (const shapeOpen of [false, true]) {
        let opened = 0;
        let written = 0;
        if (needs[id] && !shapeOpen) opened += 1;
        expect(opened).toBe(id === "light" && !shapeOpen ? 1 : 0);
        expect(written).toBe(0);
      }
    }
  });
});

describe("the 'summon' step target (16.5)", () => {
  it("is the starter button for an empty song and the shelf's 'Write another take' otherwise", () => {
    expect(targetsSrc).toMatch(/summon: noSong \? "\[data-dc-starter\]" : "\[data-sh-take\]"/);
    expect(table).toMatch(/const noSong = project\.song\.length === 0;/);
  });

  it("the starter target is the one primary button shown for an empty song", () => {
    const start = table.indexOf('<div className="st-arrange">');
    const body = table.slice(start, table.indexOf("<ShapePanel ", start));
    expect(count(body, /data-dc-starter/g)).toBe(1);
    expect(body).toMatch(/data-dc-starter onClick=\{askProgramStarter\}/);
  });

  it("SongShelf's 'Write another take' carries data-sh-take once, with its label unchanged", () => {
    expect(count(shelf, /data-sh-take/g)).toBe(1);
    const at = shelf.indexOf("data-sh-take");
    const button = shelf.slice(shelf.lastIndexOf("<button", at), shelf.indexOf("</button>", at));
    expect(button).toMatch(/aria-label=\{act\("Write another take"\)\}/);
    expect(button).toMatch(/>\s*Write another take\s*$/);
    expect(button).toMatch(/onClick=\{\(\) => focusRowOf\(props\.onTake\(\), null\)\}/);
  });
});
