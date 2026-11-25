import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { RecordKey } from "../../../src/app/audio/recordKey.js";
import type { SynthPart } from "../../../src/app/audio/rollNotes.js";
import { MelodicRoll, noteName, windowRows } from "../../../src/app/screens/SeanceTable/MelodicRoll.js";
import type { MelodicRollProps } from "../../../src/app/screens/SeanceTable/MelodicRoll.js";
import { scanMarkup } from "../a11y/scan.js";
import { button, click, findAll, mount, textOf } from "./hookHarness.js";

const CMAJOR: RecordKey = { tonic: 0, mode: "major", cents: 0 };
const part = (over: Partial<SynthPart> = {}): SynthPart => ({
  patchId: "sampler-candle-stub",
  volume: 80,
  mute: false,
  snapMode: "chromatic",
  bars: 1,
  notes: [],
  ...over,
});

const baseProps = (over: Partial<MelodicRollProps> = {}): MelodicRollProps => ({
  part: part(),
  recordKey: CMAJOR,
  octaveBase: 60,
  onChange: () => {},
  onOctave: () => {},
  announce: () => {},
  ...over,
});
const html = (over: Partial<MelodicRollProps> = {}): string =>
  renderToStaticMarkup(createElement(MelodicRoll, baseProps(over)));
const cellsOf = (tree: unknown) => findAll(tree as never, (t, p) => t === "button" && p["role"] === "checkbox");
const focusable = (tree: unknown): string[] =>
  cellsOf(tree)
    .filter((c) => c.props.tabIndex === 0)
    .map((c) => c.props["aria-label"] as string);
const key = (k: string) => ({ key: k, preventDefault: vi.fn() });

describe("MelodicRoll", () => {
  it("names each cell with its note, step and state", () => {
    const on = part({ notes: [{ pitch: 60, step: 2, length: 1, velocity: 96 }] });
    const out = html({ part: on });
    expect(out).toContain('aria-label="C4, step 3, on, velocity 96"');
    expect(out).toContain('aria-label="C4, step 4, off"');
    expect(out).toContain('aria-checked="true"');
    expect(noteName(61)).toBe("C#4");
    expect(out.match(/role="checkbox"/g)).toHaveLength(12 * 16);
  });

  it("marks on and off with a shape as well as colour", () => {
    const on = part({ notes: [{ pitch: 60, step: 0, length: 1, velocity: 96 }] });
    const out = html({ part: on });
    expect(out).toContain("\u25CF");
    expect(out).toContain("\u25CB");
  });

  it("shows only the seven scale rows in scale mode", () => {
    const scale = part({ snapMode: "scale" });
    expect(windowRows(scale, CMAJOR, 60)).toEqual([71, 69, 67, 65, 64, 62, 60]);
    const out = html({ part: scale });
    expect(out.match(/role="checkbox"/g)).toHaveLength(7 * 16);
    expect(out).not.toContain("C#4, step");
  });

  it("shows every row in scale mode when no key is known", () => {
    expect(windowRows(part({ snapMode: "scale" }), null, 60)).toHaveLength(12);
  });

  it("toggles a note through the cell's click and announces it", () => {
    const onChange = vi.fn();
    const announce = vi.fn();
    const m = mount(MelodicRoll, baseProps({ onChange, announce }));
    click(button(m.tree(), "C4, step 1, off"));
    expect(onChange.mock.calls[0]?.[0].notes).toEqual([{ pitch: 60, step: 0, length: 1, velocity: 96 }]);
    expect(announce).toHaveBeenCalledWith("C4, step 1, on, velocity 96");

    const withNote = part({ notes: [{ pitch: 60, step: 0, length: 1, velocity: 96 }] });
    const m2 = mount(MelodicRoll, baseProps({ part: withNote, onChange, announce }));
    click(button(m2.tree(), "C4, step 1, on, velocity 96"));
    expect(onChange.mock.calls[1]?.[0].notes).toEqual([]);
    expect(announce).toHaveBeenCalledWith("C4, step 1, off");
  });

  it("moves focus with the arrows and leaves it at the edges", () => {
    const m = mount(MelodicRoll, baseProps());
    // Start: highest row (B4), step 1.
    expect(focusable(m.tree())).toEqual(["B4, step 1, off"]);
    const at = (name: string) => button(m.tree(), name).props["onKeyDown"] as (e: unknown) => void;

    at("B4, step 1, off")(key("ArrowLeft"));
    expect(focusable(m.tree())).toEqual(["B4, step 1, off"]);
    at("B4, step 1, off")(key("ArrowUp"));
    expect(focusable(m.tree())).toEqual(["B4, step 1, off"]);

    at("B4, step 1, off")(key("ArrowRight"));
    expect(focusable(m.tree())).toEqual(["B4, step 2, off"]);
    at("B4, step 2, off")(key("ArrowDown"));
    expect(focusable(m.tree())).toEqual(["A#4, step 2, off"]);
    at("A#4, step 2, off")(key("End"));
    expect(focusable(m.tree())).toEqual(["A#4, step 16, off"]);
    at("A#4, step 16, off")(key("ArrowRight"));
    expect(focusable(m.tree())).toEqual(["A#4, step 16, off"]);
    at("A#4, step 16, off")(key("Home"));
    expect(focusable(m.tree())).toEqual(["A#4, step 1, off"]);
  });

  it("leaves Space and Enter to the button, which toggles through click", () => {
    const m = mount(MelodicRoll, baseProps());
    const onKeyDown = button(m.tree(), "B4, step 1, off").props["onKeyDown"] as (e: unknown) => void;
    for (const k of [" ", "Enter"]) {
      const e = key(k);
      onKeyDown(e);
      expect(e.preventDefault).not.toHaveBeenCalled();
    }
  });

  it("announces the new range from the octave buttons", () => {
    const onOctave = vi.fn();
    const announce = vi.fn();
    const m = mount(MelodicRoll, baseProps({ onOctave, announce }));
    click(button(m.tree(), "Octave up"));
    expect(onOctave).toHaveBeenLastCalledWith(1);
    expect(announce).toHaveBeenLastCalledWith("Octave up, rows C5 to B5");
    click(button(m.tree(), "Octave down"));
    expect(onOctave).toHaveBeenLastCalledWith(-1);
    expect(announce).toHaveBeenLastCalledWith("Octave down, rows C3 to B3");
  });

  it("disables the octave buttons at the ends of MIDI 24 to 108", () => {
    const low = html({ octaveBase: 24 });
    expect(low).toMatch(/disabled="">Octave down</);
    expect(low).not.toMatch(/disabled="">Octave up</);
    expect(html({ octaveBase: 96 })).toMatch(/disabled="">Octave up</);
  });

  it("nudges the velocity of the focused note by 1 and 10", () => {
    const onChange = vi.fn();
    const on = part({ notes: [{ pitch: 71, step: 0, length: 1, velocity: 96 }] });
    const m = mount(MelodicRoll, baseProps({ part: on, onChange }));
    click(button(m.tree(), "Velocity plus 10"));
    expect(onChange.mock.calls[0]?.[0].notes[0].velocity).toBe(106);
    click(button(m.tree(), "Velocity minus 1"));
    expect(onChange.mock.calls[1]?.[0].notes[0].velocity).toBe(95);
    expect(textOf(button(m.tree(), "Velocity plus 1"))).toBe("+1");
  });

  it("passes the accessibility scan in each state", () => {
    const on = part({ snapMode: "scale", bars: 2, notes: [{ pitch: 60, step: 0, length: 2, velocity: 90 }] });
    for (const over of [{}, { part: on, playingStep: 1 }, { recordKey: null }]) {
      expect(scanMarkup(html(over))).toEqual([]);
    }
  });
});
