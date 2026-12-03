// better-songs task 21.3: the Simple_Arrange split of the Arrange body.
// Requirements: 14.1, 14.2, 14.3, 14.4, 14.6, 14.7, 15.2, 15.3
//
// Limits: the Table needs the audio engine, a decoded record and layout, so a node render of Arrange with a
// real song is not possible (first-visit.test.tsx renders Table only to its first static markup, before the
// stems decode). The structure is therefore checked from the SeanceTable.tsx source (the Arrange block, split
// at <ShapePanel>), and the parts are rendered on their own: ShapePanel, readShapeFlag, SongShelf's source,
// and Program's header slot. The Hear_Intent path is covered by the existing first-visit, hearIntent and P97 tests.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ShapePanel } from "../../../../src/app/screens/SeanceTable/ShapePanel.js";
import { readShapeFlag } from "../../../../src/app/lib/storageKeys.js";

const read = (f: string): string => readFileSync(`src/app/screens/SeanceTable/${f}`, "utf8");
const table = read("SeanceTable.tsx").replace(/\r\n/g, "\n");
const shelfSrc = read("SongShelf.tsx");
const programSrc = read("Program.tsx");

const start = table.indexOf('<div className="st-arrange">');
const panelOpen = table.indexOf("<ShapePanel ", start);
const panelClose = table.indexOf("</ShapePanel>", panelOpen);
const body = table.slice(start, panelOpen); // what is shown with the panel closed (minus the panel)
const panel = table.slice(panelOpen, panelClose); // what is inside the panel

const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length;

describe("Simple_Arrange: the Arrange body outside the panel (14.1, 14.2)", () => {
  it("finds the Arrange block and its panel", () => {
    expect(start).toBeGreaterThan(0);
    expect(panelOpen).toBeGreaterThan(start);
    expect(panelClose).toBeGreaterThan(panelOpen);
  });

  it("holds the shelf, one primary button and Share, and nothing else of the editing surface", () => {
    expect(count(body, /<SongShelf\b/g)).toBe(1);
    expect(count(body, /<ShareControl\b/g)).toBe(1);
    for (const gone of ["<FormBar", "<Program", "<SectionEditor", "<MixPanel", "<PadBankPanel", "<SynthPanel", "<DanceCard"]) {
      expect(body).not.toContain(gone);
    }
  });

  it("has one primary button slot, with the three states Stop, Summon a starter and Play song as exclusive branches", () => {
    expect(count(body, /className="st-arrange-primary"/g)).toBe(1);
    const primary = body.slice(body.indexOf('className="st-arrange-primary"'), body.indexOf("<ShareControl"));
    // Every button in the slot carries cp-primary; exactly three branches, one rendered at a time (a ternary chain).
    expect(count(primary, /<button\b/g)).toBe(3);
    expect(count(primary, /cp-primary/g)).toBe(3);
    expect(primary).toMatch(/songState\.playing \? \(/);
    expect(primary).toMatch(/project\.song\.length === 0 \? \(/);
  });

  it("empty song: the primary button reads 'Summon a starter' (14.3); there is no 'Play song' in that branch", () => {
    const primary = body.slice(body.indexOf('className="st-arrange-primary"'), body.indexOf("<ShareControl"));
    const empty = primary.slice(primary.indexOf("project.song.length === 0"), primary.indexOf(") : (", primary.indexOf("project.song.length === 0")));
    expect(empty).toMatch(/Summon a starter/);
    expect(empty).not.toMatch(/Play song/);
    expect(empty).toMatch(/onClick=\{askProgramStarter\}/);
  });

  it("song with Sections: 'Play song' is the final branch and appears once (14.4)", () => {
    const primary = body.slice(body.indexOf('className="st-arrange-primary"'), body.indexOf("<ShareControl"));
    const last = primary.slice(primary.lastIndexOf(") : ("));
    expect(last).toMatch(/Play song/);
    expect(last).not.toMatch(/Summon a starter/);
    expect(count(body, />\s*Play song\s*</g)).toBe(1);
    expect(count(body, /data-play-song/g)).toBe(1);
  });
});

describe("Simple_Arrange: the panel (14.6, 14.7, 15.2)", () => {
  it("holds the form buttons, the Program, the Section editor and the mix desk", () => {
    for (const part of ["<FormBar", "<Program", "<SectionEditor", "<MixPanel"]) expect(panel).toContain(part);
  });

  it("has no 'Summon a starter' and no 'Play song' anywhere in Arrange outside the primary slot", () => {
    expect(panel).not.toMatch(/Summon a starter|Play song/);
    expect(panel).not.toMatch(/onSummonStarter=/);
    expect(panel).not.toMatch(/data-dc-starter|data-play-song/);
    // Program's own header starter only renders when a handler is given, and the panel gives none.
    expect(programSrc).toMatch(/props\.onSummonStarter !== undefined/);
    // Nothing in Arrange outside the slot mentions either label as visible text.
    const outside = body.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    expect(count(outside, />\s*Summon a starter\s*</g)).toBe(1);
    expect(count(outside, />\s*Play song\s*</g)).toBe(1);
  });

  it("keeps the replace-with-confirm path behind the one button (a starter on an empty song only)", () => {
    expect(body).toMatch(/starterAsk \? \(\s*<StarterConfirm/);
    expect(count(table, /askProgramStarter/g)).toBeGreaterThanOrEqual(2);
  });

  it("the shelf still offers 'Write another take' (and its Undo)", () => {
    expect(shelfSrc).toMatch(/act\("Write another take"\)/);
    expect(shelfSrc).toMatch(/\bUndo\b/);
    expect(body).toMatch(/canUndo=\{shelf\.canUndo\}/);
    expect(body).toMatch(/\{\.\.\.shelfHandlers\}/);
  });

  it("lifts the bounce and vary controls into the Program's header slot, inside the panel", () => {
    expect(panel).toMatch(/headerSlot=\{/);
    expect(panel).toContain("bounceButtons(");
  });
});

describe("Shape panel closed by default (15.2, 15.3)", () => {
  it("with no stored flag the flag reads closed, and so does a missing or failing storage", () => {
    const empty = { getItem: () => null, setItem: () => {}, removeItem: () => {} } as never;
    const throws = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {},
      removeItem: () => {},
    } as never;
    expect(readShapeFlag(empty)).toBe(false);
    expect(readShapeFlag(null)).toBe(false);
    expect(readShapeFlag(throws)).toBe(false);
  });

  it("the table starts from the flag read, and writes it only from the user's toggle", () => {
    expect(table).toMatch(/useState\(\(\) => readShapeFlag\(shapeStorage\)\)/);
    expect(count(table, /writeShapeFlag\(/g)).toBe(1);
    const toggle = table.slice(table.indexOf("const toggleShape"), table.indexOf("const openShapeForGuide"));
    expect(toggle).toMatch(/writeShapeFlag\(/);
  });

  it("closed, only the 'Shape it yourself' header shows: the body is hidden and inert, and the header says collapsed", () => {
    const inner = createElement("span", null, "Program and mix desk");
    const closed = renderToStaticMarkup(createElement(ShapePanel, { open: false, onToggle: () => {}, children: inner }));
    expect(closed).toContain("Shape it yourself");
    expect(closed).toMatch(/aria-expanded="false"/);
    expect(closed).toMatch(/class="st-shape-body"[^>]*hidden=""|hidden=""[^>]*class="st-shape-body"/);
    expect(closed).toMatch(/\binert=""/);
    const open = renderToStaticMarkup(createElement(ShapePanel, { open: true, onToggle: () => {}, children: inner }));
    expect(open).toMatch(/aria-expanded="true"/);
    expect(open).not.toMatch(/\bhidden=""/);
  });
});

describe("Hear_Intent still builds and plays the Starter (14.7)", () => {
  it("keeps the three plan branches and the play step wired in the table", () => {
    expect(table).toMatch(/plan\.kind === "write-take-1"\)\s*\{\s*onSummonStarter\(\)/);
    expect(table).toMatch(/plan\.kind === "add-take"\)\s*\{\s*const out = writeTakeNow\(\)/);
    expect(table).toMatch(/setHearGo\(true\)/);
    expect(table).toMatch(/if \(!hearGo\) return;[\s\S]*?startSong\(\)/);
  });
});
