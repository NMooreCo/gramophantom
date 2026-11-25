import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { libraryOf } from "../../../src/app/audio/patchLibrary.js";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary.js";
import type { RecordKey } from "../../../src/app/audio/recordKey.js";
import { setSnapMode } from "../../../src/app/audio/rollNotes.js";
import type { SynthPart } from "../../../src/app/audio/rollNotes.js";
import { MAX_PARTS } from "../../../src/app/audio/sceneModel.js";
import { RANGES } from "../../../src/app/audio/synthParams/ranges.js";
import { SynthPanel } from "../../../src/app/screens/SeanceTable/SynthPanel.js";
import type { SynthPanelProps } from "../../../src/app/screens/SeanceTable/SynthPanel.js";
import { scanMarkup } from "../a11y/scan.js";
import { button, click, findAll } from "./hookHarness.js";

const CMAJOR: RecordKey = { tonic: 0, mode: "major", cents: 0 };
const library = libraryOf([]);
const part = (patchId: string, over: Partial<SynthPart> = {}): SynthPart => ({
  patchId,
  volume: 80,
  mute: false,
  snapMode: "chromatic",
  bars: 1,
  notes: [],
  ...over,
});
const first = FACTORY_PRESETS[0]!.id;

const baseProps = (over: Partial<SynthPanelProps> = {}): SynthPanelProps => ({
  parts: [part(first)],
  library,
  selectedPart: 0,
  recordKey: CMAJOR,
  onAddPart: () => {},
  onRemovePart: () => {},
  onSelectPart: () => {},
  onChangePart: () => {},
  onChangeParams: () => {},
  announce: () => {},
  ...over,
});
const html = (over: Partial<SynthPanelProps> = {}): string =>
  renderToStaticMarkup(createElement(SynthPanel, baseProps(over)));
// SynthPanel has no hooks, so calling it gives the element tree directly.
const tree = (over: Partial<SynthPanelProps> = {}) => SynthPanel(baseProps(over));

describe("SynthPanel", () => {
  it("refuses a fifth part with the message", () => {
    const onAddPart = vi.fn();
    const announce = vi.fn();
    const four = Array.from({ length: MAX_PARTS }, () => part(first));
    click(button(tree({ parts: four, onAddPart, announce }), "Add part"));
    expect(onAddPart).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith("A scene holds 4 parts");
    expect(html({ parts: four })).toContain("A scene holds 4 parts");
    expect(html()).not.toContain("A scene holds 4 parts");
  });

  it("adds a part while there is room", () => {
    const onAddPart = vi.fn();
    click(button(tree({ onAddPart }), "Add part"));
    expect(onAddPart).toHaveBeenCalledTimes(1);
  });

  it("shows one control for every RANGES field of each engine", () => {
    for (const preset of FACTORY_PRESETS) {
      const t = tree({ parts: [part(preset.id)] });
      const [group] = findAll(t, (_tag, p) => p["aria-label"] === `${preset.patch.name} settings`);
      expect(group, preset.patch.name).toBeDefined();
      // the-program R25.1: the controls are grouped into Knob groups; each setting has one control.
      const controls = findAll(group!, (_tag, p) => typeof p["data-setting"] === "string");
      expect(controls, preset.patch.name).toHaveLength(Object.keys(RANGES[preset.patch.engine]).length);
    }
  });

  it("reports pressed state on Mute and Chromatic", () => {
    const out = html({ parts: [part(first, { mute: true, snapMode: "scale" })] });
    expect(out).toMatch(/aria-pressed="true"[^>]*>Mute</);
    expect(out).toMatch(/aria-pressed="false"[^>]*>Chromatic</);
  });

  it("snaps notes and announces the count when Chromatic goes off", () => {
    const notes = [
      { pitch: 61, step: 0, length: 1, velocity: 96 },
      { pitch: 60, step: 1, length: 1, velocity: 96 },
    ];
    const chromatic = part(first, { notes });
    const expected = setSnapMode(chromatic, "scale", CMAJOR);
    expect(expected.moved).toBe(1);
    const onChangePart = vi.fn();
    const announce = vi.fn();
    click(button(tree({ parts: [chromatic], onChangePart, announce }), "Chromatic"));
    expect(onChangePart).toHaveBeenCalledWith(0, expected.part);
    expect(onChangePart.mock.calls[0]![1].snapMode).toBe("scale");
    expect(announce).toHaveBeenCalledWith("1 notes moved to the scale");
  });

  it("turning Chromatic on keeps every note", () => {
    const notes = [{ pitch: 61, step: 0, length: 1, velocity: 96 }];
    const onChangePart = vi.fn();
    const announce = vi.fn();
    const scale = part(first, { snapMode: "scale", notes });
    click(button(tree({ parts: [scale], onChangePart, announce }), "Chromatic"));
    expect(onChangePart.mock.calls[0]![1]).toEqual({ ...scale, snapMode: "chromatic" });
    expect(announce).toHaveBeenCalledWith("Chromatic on");
  });

  it("says when no key is known", () => {
    expect(html({ recordKey: null })).toContain("No key known for this record");
    expect(html()).not.toContain("No key known for this record");
  });

  it("shows patch names as text, not markup", () => {
    const evil: LibraryEntry = {
      id: "user-1",
      factory: false,
      patch: { ...FACTORY_PRESETS[0]!.patch, name: "<b>x</b>", params: { ...FACTORY_PRESETS[0]!.patch.params } },
    };
    const out = html({ parts: [part("user-1")], library: [...library, evil] });
    expect(out).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(out).not.toContain("<b>x</b>");
  });

  it("passes the accessibility scan for each engine and with four parts", () => {
    for (const preset of FACTORY_PRESETS) {
      expect(scanMarkup(html({ parts: [part(preset.id)] })), preset.patch.name).toEqual([]);
    }
    const four = Array.from({ length: MAX_PARTS }, () => part(first));
    expect(scanMarkup(html({ parts: four, recordKey: null }))).toEqual([]);
  });
});
