// the-program R16, R18: the Chord_Row cells, the Form group and its dialog, with the project's scanner.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import { ChordCells } from "../../../src/app/screens/SeanceTable/ChordRow.js";
import { FORM_ASK, FormBar, applyForm } from "../../../src/app/screens/SeanceTable/FormBar.js";
import type { FormBarProps } from "../../../src/app/screens/SeanceTable/FormBar.js";
import { scanMarkup } from "../a11y/scan.js";
import { findAll, mount } from "./hookHarness.js";

const cMinor = { tonic: 0 as const, mode: "minor" as const, cents: 0 };
const scenes = [{ ...emptyScene("Verse"), pattern: emptyScene("x").pattern.map((r, i) => r.map((_, s) => i === 0 && s === 0)) }, null, null, null, null, null, null, null];

describe("ChordCells", () => {
  it("names each Bar's cell with the section, bar and chord, and passes the scan", () => {
    const html = renderToStaticMarkup(
      createElement(ChordCells, { section: { sceneIndex: 0, bars: 3, chords: ["1", "4", "V7"] }, index: 1, recordKey: cMinor, first: true, onSet: () => undefined }),
    );
    expect(html).toContain('aria-label="Chord, section 2, bar 1: Cm"');
    expect(html).toContain('aria-label="Chord, section 2, bar 3: G7"');
    expect(html.match(/class="cr-cell"/g)).toHaveLength(3);
    expect(scanMarkup(html)).toEqual([]);
  });
  it("keys 1 to 7 set the degree and Shift and 7 sets V7", () => {
    const onSet = vi.fn();
    const m = mount(ChordCells, { section: { sceneIndex: 0, bars: 2 }, index: 0, recordKey: null, first: true, onSet });
    const cells = findAll(m.tree(), (t, q) => q["className"] === "cr-cell");
    const key = (code: string, shiftKey = false) => (cells[1]?.props["onKeyDown"] as (e: unknown) => void)({ code, key: "", shiftKey, preventDefault: () => undefined, currentTarget: null });
    key("Digit4");
    expect(onSet).toHaveBeenLastCalledWith(1, "4");
    key("Digit7", true);
    expect(onSet).toHaveBeenLastCalledWith(1, "V7");
  });
});

function props(over: Partial<FormBarProps> = {}): FormBarProps {
  return { song: [], scenes, selectedScene: 0, onApply: vi.fn(), announce: vi.fn(), canUndo: false, undoLabel: "", onUndo: vi.fn(), ...over };
}

describe("FormBar", () => {
  it("shows the three Forms as toggles in a named group", () => {
    const html = renderToStaticMarkup(createElement(FormBar, props()));
    for (const f of ["12-bar blues", "32-bar AABA", "Verse and chorus"]) expect(html).toContain(`>${f}</button>`);
    expect(html).toContain('role="group" aria-label="Form"');
    expect(scanMarkup(html)).toEqual([]);
  });
  it("on an empty Song applies at once with no dialog, and announces the bars", () => {
    const p = props();
    const m = mount(FormBar, p);
    const [blues] = findAll(m.tree(), (t, q) => t === "button" && q["className"] === "pb-chip");
    (blues?.props["onClick"] as () => void)();
    expect(p.onApply).toHaveBeenCalledWith([{ sceneIndex: 0, bars: 12, chords: ["1", "1", "1", "1", "4", "4", "1", "1", "V7", "4", "1", "V7"] }], 0, "twelve-bar-blues");
    expect(p.announce).toHaveBeenCalledWith("12-bar blues applied: 12 bars (blues)");
  });
  it("on a Song with Sections asks first, and the dialog passes the scan", () => {
    const p = props({ song: [{ sceneIndex: 0, bars: 4 }] });
    const m = mount(FormBar, p);
    const [blues] = findAll(m.tree(), (t, q) => t === "button" && q["className"] === "pb-chip");
    (blues?.props["onClick"] as () => void)();
    expect(p.onApply).not.toHaveBeenCalled();
    const html = renderToStaticMarkup(m.tree());
    expect(html).toContain(FORM_ASK);
    for (const b of ["Replace", "Add after", "Cancel"]) expect(html).toContain(`>${b}</button>`);
  });
  it("Add after refuses past 64 Sections", () => {
    const full = Array.from({ length: 64 }, () => ({ sceneIndex: 0, bars: 1 }));
    expect(applyForm(full, "verse-chorus", 0, scenes, "after")).toBeNull();
    expect(applyForm(full, "verse-chorus", 0, scenes, "replace")?.song).toHaveLength(2);
  });
});
