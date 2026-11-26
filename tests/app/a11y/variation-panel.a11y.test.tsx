// Accessibility scan and behaviour checks for the Variation_Panel and "Vary the repeats".
// Uses the dependency-free scanner in ./scan.ts. Requirements 7.1, 7.2, 7.12.
import { createElement } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ASPECTS } from "../../../src/app/audio/variation.js";
import type { Aspect, Strength } from "../../../src/app/audio/variation.js";
import { VariationPanel } from "../../../src/app/screens/SeanceTable/VariationPanel.js";
import { VaryRepeats } from "../../../src/app/screens/SeanceTable/VaryRepeats.js";
import { FULL_REASON, NO_CHANGE_MESSAGE } from "../../../src/app/screens/SeanceTable/useVariations.js";
import type { UseVariations } from "../../../src/app/screens/SeanceTable/useVariations.js";
import { findAll, mount, textOf } from "../components/hookHarness.js";
import { scanMarkup } from "./scan.js";

const markup = (el: ReactElement): string => renderToStaticMarkup(el);

const make = (over: Partial<UseVariations> = {}): UseVariations => ({
  aspects: new Set<Aspect>(ASPECTS),
  setAspects: () => {},
  strength: "clear",
  setStrength: () => {},
  sourceLabel: "Scene A, Verse",
  writeDisabledReason: "",
  onWrite: () => {},
  canAnother: false,
  anotherDisabledReason: "",
  onAnother: () => {},
  repeatDisabledReason: "",
  onRepeatPass: () => {},
  notice: "",
  canUndo: false,
  undoLabel: "",
  onUndo: () => {},
  ...over,
});

const STATES: Record<string, Partial<UseVariations>> = {
  enabled: {},
  "disabled with a reason": {
    writeDisabledReason: FULL_REASON,
    repeatDisabledReason: "No scene repeats in this song.",
    anotherDisabledReason: "Another works on a variation you have not edited yet.",
  },
  "notice shown": { notice: NO_CHANGE_MESSAGE },
  "Another and Undo visible": { canAnother: true, canUndo: true, undoLabel: "Scene A2" },
  "subtle with one aspect": { strength: "subtle", aspects: new Set<Aspect>(["melody"]) },
};

describe("Variation_Panel and VaryRepeats accessibility scan", () => {
  for (const [name, over] of Object.entries(STATES)) {
    it(`VariationPanel, ${name}: no violations`, () => {
      const out = markup(createElement(VariationPanel, { variations: make(over) }));
      expect(out).toContain('role="radiogroup"');
      expect(scanMarkup(out)).toEqual([]);
    });
    it(`VaryRepeats, ${name}: no violations`, () => {
      const out = markup(createElement(VaryRepeats, { variations: make(over) }));
      expect(out).toContain("Vary the repeats");
      expect(scanMarkup(out)).toEqual([]);
    });
  }

  it("the radiogroup has one Tab stop and the Arrow keys move the choice", () => {
    const setStrength = vi.fn<(s: Strength) => void>();
    const radios = (v: UseVariations) =>
      findAll(mount(VariationPanel, { variations: v }).tree(), (_t, p) => p["role"] === "radio");
    const rs = radios(make({ setStrength }));
    expect(rs.map((r) => textOf(r.props.children))).toEqual(["Subtle", "Clear", "Bold"]);
    expect(rs.map((r) => r.props["tabIndex"])).toEqual([-1, 0, -1]);
    expect(rs.map((r) => r.props["aria-checked"])).toEqual([false, true, false]);
    const key = (i: number, k: string): void =>
      (rs[i]!.props["onKeyDown"] as (e: unknown) => void)({ key: k, preventDefault: () => {} });
    key(1, "ArrowRight");
    key(1, "ArrowLeft");
    key(1, "End");
    key(1, "Home");
    key(2, "ArrowDown");
    key(0, "ArrowUp");
    expect(setStrength.mock.calls.map((c) => c[0])).toEqual(["bold", "subtle", "bold", "subtle", "subtle", "bold"]);
    // The Tab stop follows the choice.
    for (const [s, stops] of [
      ["subtle", [0, -1, -1]],
      ["bold", [-1, -1, 0]],
    ] as const) {
      expect(radios(make({ strength: s })).map((r) => r.props["tabIndex"])).toEqual(stops);
    }
  });

  it("the checkboxes have accessible names", () => {
    const out = markup(createElement(VariationPanel, { variations: make() }));
    const names = [...out.matchAll(/<label[^>]*><input[^>]*type="checkbox"[^>]*\/?><span>([^<]*)<\/span><\/label>/g)].map(
      (m) => m[1],
    );
    expect(names).toEqual(["Melody", "Bass", "Drums", "Pads", "Sound"]);
    expect(scanMarkup(out)).toEqual([]);
  });

  it("the Choices disclosure is closed by default, controls the region, and toggles aria-expanded", () => {
    const m = mount(VariationPanel, { variations: make() });
    const disclosure = () =>
      findAll(m.tree(), (t, p) => t === "button" && textOf(p.children) === "Choices")[0]!;
    const region = () => findAll(m.tree(), (_t, p) => p["className"] === "vp-choices")[0]!;
    expect(disclosure().props["aria-expanded"]).toBe(false);
    expect(region().props["hidden"]).toBe(true);
    expect(disclosure().props["aria-controls"]).toBe(region().props["id"]);
    (disclosure().props["onClick"] as () => void)();
    expect(disclosure().props["aria-expanded"]).toBe(true);
    expect(region().props["hidden"]).toBe(false);
    const out = markup(createElement(VariationPanel, { variations: make() }));
    expect(out).toContain('aria-expanded="false"');
    expect(out).toMatch(/aria-controls="([^"]+)"[^>]*>Choices/);
  });

  it("the write button's name names the Scene", () => {
    const tree = mount(VariationPanel, { variations: make() }).tree();
    const [write] = findAll(tree, (t, p) => t === "button" && textOf(p.children).startsWith("Write a variation"));
    expect(textOf(write!.props.children)).toBe("Write a variation of Scene A, Verse");
  });

  it("aria-describedby points at the reason line, which is always rendered", () => {
    for (const [name, over] of Object.entries(STATES)) {
      for (const el of [VariationPanel, VaryRepeats]) {
        const out = markup(createElement(el, { variations: make(over) }));
        const buttons = [...out.matchAll(/<button\b[^>]*aria-describedby="([^"]+)"[^>]*>/g)];
        expect(buttons.length, name).toBeGreaterThan(0);
        for (const b of buttons) {
          const reason = new RegExp(`<p class="vp-reason[^"]*" id="${b[1]!.replace(/[:]/g, "\\:")}"[^>]*>([^<]*)</p>`).exec(out);
          expect(reason, `${name}: line for ${b[1]}`).not.toBeNull();
        }
      }
    }
    const blocked = markup(createElement(VariationPanel, { variations: make(STATES["disabled with a reason"]) }));
    expect(blocked).toContain(FULL_REASON);
    const shown = markup(createElement(VariationPanel, { variations: make(STATES["notice shown"]) }));
    expect(shown).toContain(NO_CHANGE_MESSAGE);
  });
});
