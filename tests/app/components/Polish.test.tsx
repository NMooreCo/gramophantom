// the-program R23.7, R24.8, R25.12: the starter's bass line shows when the roll opens, the Knob's keys
// and typed entry, and the patch cards.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { knobSpecFromRange } from "../../../src/app/audio/knobScale.js";
import { openWindow } from "../../../src/app/audio/rollWindow.js";
import type { SynthPart } from "../../../src/app/audio/rollNotes.js";
import { Knob } from "../../../src/app/components/Knob.js";
import { MelodicRoll } from "../../../src/app/screens/SeanceTable/MelodicRoll.js";
import { PatchBrowser } from "../../../src/app/screens/SeanceTable/PatchBrowser.js";
import { scanMarkup } from "../a11y/scan.js";
import { findAll, mount } from "./hookHarness.js";

describe("the Melodic_Roll opens on the notes", () => {
  it("shows at least one punched cell of the starter's Upright bass line", () => {
    // better-songs 11.4: the starter writes no synth notes now, so the project holds a hand-built Upright bass part.
    const preset = FACTORY_PRESETS.find((f) => f.patch.engine === "upright-bass");
    expect(preset).toBeDefined();
    const bass: SynthPart = {
      patchId: preset!.id,
      volume: 80,
      mute: false,
      snapMode: "scale",
      bars: 1,
      notes: [
        { pitch: 36, step: 0, length: 4, velocity: 100 },
        { pitch: 43, step: 4, length: 4, velocity: 90 },
        { pitch: 41, step: 8, length: 4, velocity: 90 },
        { pitch: 43, step: 12, length: 4, velocity: 90 },
      ],
    };
    const base = openWindow(bass.notes, true);
    expect(base).toBeLessThan(60);
    const html = renderToStaticMarkup(
      createElement(MelodicRoll, { part: bass, recordKey: { tonic: 0, mode: "minor", cents: -18 }, octaveBase: base, playingStep: null, onChange: () => undefined, onOctave: () => undefined, announce: () => undefined }),
    );
    expect(html).toMatch(/data-on="true"/);
    // At the old C4 window the line was hidden: no punched cell, and the roll says where the notes are.
    const old = renderToStaticMarkup(
      createElement(MelodicRoll, { part: bass, recordKey: { tonic: 0, mode: "minor", cents: -18 }, octaveBase: 60, playingStep: null, onChange: () => undefined, onOctave: () => undefined, announce: () => undefined }),
    );
    expect(old).not.toMatch(/data-on="true"/);
    expect(old).toMatch(/\d+ notes below/);
  });
});

describe("Knob", () => {
  const spec = knobSpecFromRange("cutoffHz", { min: 100, max: 18000 });
  it("moves by step on arrows, by a tenth on Page keys, to the ends on Home and End", () => {
    const onChange = vi.fn();
    const m = mount(Knob, { label: "Filter", spec, value: 1000, onChange });
    const [disc] = findAll(m.tree(), (_t, p) => p["role"] === "slider");
    const key = (k: string) => (disc?.props["onKeyDown"] as (e: unknown) => void)({ key: k, preventDefault: () => undefined });
    key("ArrowUp");
    expect(onChange.mock.lastCall?.[0]).toBeGreaterThan(1000);
    key("PageDown");
    expect(onChange.mock.lastCall?.[0]).toBeLessThan(1000);
    key("Home");
    expect(onChange).toHaveBeenLastCalledWith(100);
    key("End");
    expect(onChange).toHaveBeenLastCalledWith(18000);
  });
  it("commits a typed value on Enter and refuses one outside the range, naming the range", () => {
    const onChange = vi.fn();
    const m = mount(Knob, { label: "Filter", spec, value: 1000, onChange });
    const field = () => findAll(m.tree(), (t) => t === "input")[0]!;
    (field().props["onFocus"] as (e: unknown) => void)({ currentTarget: { select: () => undefined } });
    (field().props["onChange"] as (e: unknown) => void)({ currentTarget: { value: "6.2k" } });
    (field().props["onKeyDown"] as (e: unknown) => void)({ key: "Enter", preventDefault: () => undefined });
    expect(onChange).toHaveBeenLastCalledWith(6200);
    (field().props["onFocus"] as (e: unknown) => void)({ currentTarget: { select: () => undefined } });
    (field().props["onChange"] as (e: unknown) => void)({ currentTarget: { value: "40000" } });
    (field().props["onKeyDown"] as (e: unknown) => void)({ key: "Enter", preventDefault: () => undefined });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(renderToStaticMarkup(m.tree())).toContain("type a number from 100 Hz to 18 kHz");
  });
});

describe("patch cards", () => {
  it("show the name, Factory or Yours, the engine, In use, and named buttons; a Factory_Preset has no Rename or Delete", () => {
    const preset = FACTORY_PRESETS[0]!;
    const mine = { id: "user-1", factory: false, patch: { ...structuredClone(preset.patch), name: "Mine" } };
    const html = renderToStaticMarkup(
      createElement(PatchBrowser, {
        userEntries: [mine],
        currentId: "user-1",
        scenes: [{ name: "Scene A", parts: [{ patchId: "user-1" }] }],
        onLibraryChange: () => undefined,
        onAudition: () => ({ ok: true as const }),
        onStopAudition: () => undefined,
        onClose: () => undefined,
        announce: () => undefined,
      }),
    );
    expect(html).toContain(">Yours<");
    expect(html).toContain(">Factory<");
    expect(html).toContain(">In use<");
    expect(html).toContain('aria-label="Audition Mine"');
    expect(html).toContain('aria-label="Delete Mine"');
    expect(html).not.toContain(`aria-label="Rename ${preset.patch.name}"`);
    expect(html).not.toContain(`aria-label="Delete ${preset.patch.name}"`);
    expect(scanMarkup(html)).toEqual([]);
  });
});
