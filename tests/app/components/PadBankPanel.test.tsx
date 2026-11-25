// the-program R1, R2, R3.11, R4: the Pad_Bank panel, the pad editor and the Knob, with the project's scanner.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultPadSettings, emptyBank } from "../../../src/app/audio/padBank.js";
import type { PadBank } from "../../../src/app/audio/padBank.js";
import { knobSpecFromRange } from "../../../src/app/audio/knobScale.js";
import { Knob } from "../../../src/app/components/Knob.js";
import { PadBankPanel, padName } from "../../../src/app/screens/SeanceTable/PadBankPanel.js";
import type { PadBankPanelProps } from "../../../src/app/screens/SeanceTable/PadBankPanel.js";
import { PadEditor } from "../../../src/app/screens/SeanceTable/PadEditor.js";
import type { PadEditorProps } from "../../../src/app/screens/SeanceTable/PadEditor.js";
import { scanMarkup } from "../a11y/scan.js";
import { findAll, mount } from "./hookHarness.js";

function filled(): PadBank {
  const b = emptyBank("b1", "Voice phrases");
  const pads = [...b.pads];
  pads[0] = { slice: { lane: "voice", start: 18.42, end: 19.1 }, settings: { ...defaultPadSettings(), mode: "hold" }, label: "down home" };
  return { ...b, pads };
}
const banks: PadBank[] = [filled(), emptyBank("b2", "Band hits")];

function props(over: Partial<PadBankPanelProps> = {}): PadBankPanelProps {
  return {
    banks,
    current: 0,
    mapped: false,
    onSelectBank: vi.fn(),
    onAddBank: vi.fn(),
    onRenameBank: vi.fn(() => null),
    onDuplicateBank: vi.fn(),
    onDeleteBank: vi.fn(),
    canUndo: false,
    onUndo: vi.fn(),
    onPadDown: vi.fn(() => ({ ok: true as const })),
    onPadUp: vi.fn(),
    editing: 0,
    onEdit: vi.fn(),
    onDropSlice: vi.fn(),
    laneName: (k) => k,
    message: "",
    ...over,
  };
}

describe("PadBankPanel", () => {
  it("shows a tab per bank in a tablist and 16 pads, empty ones saying so", () => {
    const html = renderToStaticMarkup(createElement(PadBankPanel, props()));
    expect(html).toContain('role="tablist" aria-label="Pad bank"');
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html).toContain('aria-selected="true"');
    expect(html.match(/class="pb-pad"/g)).toHaveLength(16);
    expect(html).toContain('aria-label="Pad 1 (1): down home, voice, hold"');
    expect(html).toContain('aria-label="Pad 16 (;): empty"');
    expect(html).toContain("+ New bank");
    expect(html).toContain("Shift and 1 to 8 switches bank");
    expect(padName(banks[1] as PadBank, 8, (k) => k)).toBe("Pad 9 (A): empty");
  });
  it("passes the accessibility scan, with and without Undo", () => {
    for (const over of [{}, { canUndo: true, undoLabel: "bank B", message: "Deleted bank B" }, { current: 1 }]) {
      expect(scanMarkup(renderToStaticMarkup(createElement(PadBankPanel, props(over))))).toEqual([]);
    }
  });
  it("arrow keys move between tabs and a pad hit reaches onPadDown", () => {
    const p = props();
    const m = mount(PadBankPanel, p);
    const [first] = findAll(m.tree(), (t, q) => t === "button" && q["role"] === "tab");
    (first?.props["onKeyDown"] as (e: unknown) => void)({ key: "ArrowRight", preventDefault: () => undefined });
    expect(p.onSelectBank).toHaveBeenCalledWith(1);
    const pads = findAll(m.tree(), (t, q) => t === "button" && q["className"] === "pb-pad");
    (pads[0]?.props["onPointerDown"] as (e: unknown) => void)({ button: 0, pointerType: "mouse" });
    expect(p.onPadDown).toHaveBeenCalledWith(0);
    const [add] = findAll(m.tree(), (t, q) => t === "button" && q["className"] === "pb-btn pb-new");
    (add?.props["onClick"] as () => void)();
    expect(p.onAddBank).toHaveBeenCalled();
  });
});

function editorProps(over: Partial<PadEditorProps> = {}): PadEditorProps {
  return {
    bank: filled(),
    bankIndex: 0,
    index: 0,
    laneName: (k) => k,
    laneLength: () => 60,
    selection: null,
    onSetting: vi.fn(),
    onSliceTimes: vi.fn(() => null),
    onLabel: vi.fn(() => null),
    onFill: vi.fn(),
    onClear: vi.fn(),
    onPreview: vi.fn(),
    ...over,
  };
}

describe("PadEditor and Knob", () => {
  it("a filled pad shows the eight knobs, the modes, reverse and the choke group", () => {
    const html = renderToStaticMarkup(createElement(PadEditor, editorProps()));
    expect(html.match(/role="slider"/g)).toHaveLength(8);
    for (const k of ["pitch", "gain", "start", "end", "attack", "release", "filter", "warble"]) {
      expect(html).toContain(`aria-label="Pad 1 (1) of bank A ${k}"`);
    }
    expect(html).toContain('aria-valuetext="18.42 s"');
    expect(html).toContain('aria-pressed="true">Hold');
    expect(html).toContain(">Reverse<");
    expect(html).toContain("Choke group");
    expect(html).toContain("Pick a stretch of a lane first.");
    expect(scanMarkup(html)).toEqual([]);
  });
  it("an empty pad offers Fill from selection, enabled once a selection exists", () => {
    const empty = editorProps({ index: 3 });
    const html = renderToStaticMarkup(createElement(PadEditor, empty));
    expect(html).toContain("is empty");
    expect(html).toContain('aria-disabled="true"');
    const ok = renderToStaticMarkup(createElement(PadEditor, editorProps({ index: 3, selection: { lane: "band", start: 1, end: 2 } })));
    expect(ok).not.toContain('aria-disabled="true"');
    expect(scanMarkup(html)).toEqual([]);
    expect(scanMarkup(ok)).toEqual([]);
  });
  it("a Knob is a named slider with its range, value and value text, and a typed-entry field", () => {
    const spec = knobSpecFromRange("cutoffHz", { min: 100, max: 18000 });
    const html = renderToStaticMarkup(createElement(Knob, { label: "Filter", spec, value: 6200, onChange: () => undefined }));
    expect(html).toContain('role="slider"');
    expect(html).toContain('aria-valuemin="100"');
    expect(html).toContain('aria-valuemax="18000"');
    expect(html).toContain('aria-valuenow="6200"');
    expect(html).toContain('aria-valuetext="6.2 kHz"');
    expect(html).toContain('aria-label="Filter, type a value"');
    expect(scanMarkup(html)).toEqual([]);
  });
});
