// Light smoke tests for the strip parts (mixing-desk task 7.2). The full component tests are task 7.6.
// Validates: Requirements 1.9, 2.5, 13.1, 13.9, 13.10, 14.10
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_STRIP, LEVEL_STOPS } from "../../../src/app/audio/deskModel.js";
import { DeskResetConfirm } from "../../../src/app/screens/SeanceTable/DeskResetConfirm.js";
import { fractionOf, levelAtFraction, levelFraction, valueAtFraction } from "../../../src/app/screens/SeanceTable/DeskSlider.js";
import { MixStrip } from "../../../src/app/screens/SeanceTable/MixStrip.js";
import type { MixStripProps } from "../../../src/app/screens/SeanceTable/MixStrip.js";

const noop = (): void => undefined;
const base: MixStripProps = {
  id: "lane:voice",
  name: "Voice",
  glow: "var(--glow-voice)",
  strip: { ...DEFAULT_STRIP, level: -3.5, pan: -40, send: 30 },
  roomOff: true,
  onPreview: noop,
  onCommit: noop,
  onCancel: noop,
  onToggle: noop,
  onReset: noop,
};
const html = (over: Partial<MixStripProps> = {}): string => renderToStaticMarkup(createElement(MixStrip, { ...base, ...over }));

describe("MixStrip", () => {
  it("names every control and states its value in words", () => {
    const h = html();
    expect(h).toContain('aria-label="Voice level"');
    expect(h).toContain('aria-valuetext="Voice level, minus 3.5 decibels"');
    expect(h).toContain('aria-valuetext="Voice pan, 40 left"');
    expect(h).toContain('aria-valuetext="Voice room send, 30 percent"');
    expect(h).toContain('aria-label="Mute Voice"');
    expect(h).toContain('aria-label="Solo Voice"');
    expect(h).toContain('aria-label="Voice peak"');
    expect(h).toContain("Room is off");
  });

  it("puts the Level slider at -60.5 for minus infinity", () => {
    const h = html({ strip: { ...DEFAULT_STRIP, level: Number.NEGATIVE_INFINITY } });
    expect(h).toContain('aria-valuemin="-60.5"');
    expect(h).toContain('aria-valuenow="-60.5"');
  });

  it("reports pressed state on Mute and Solo", () => {
    const h = html({ strip: { ...DEFAULT_STRIP, mute: true } });
    expect(h).toMatch(/aria-pressed="true"[^>]*aria-label="Mute Voice"/);
    expect(h).toMatch(/aria-pressed="false"[^>]*aria-label="Solo Voice"/);
  });

  it("draws a Greyed_Lane with the fixed sentence and no controls", () => {
    const h = html({ greyed: true });
    expect(h).toContain("didn&#x27;t come through cleanly");
    expect(h).not.toMatch(/role="slider"|<button|<input|role="meter"/);
  });

  it("disables controls with aria-disabled and states the reason in text, keeping Reset strip live", () => {
    const h = html({ disabledReason: "plays nothing in this song" });
    expect(h).toContain("plays nothing in this song");
    // Three sliders, three number fields, Mute and Solo.
    expect((h.match(/aria-disabled="true"/g) ?? []).length).toBe(8);
    expect(h).toMatch(/aria-describedby="[^"]+"/);
    expect(h.match(/<button[^>]*aria-label="Reset strip Voice"[^>]*>/)?.[0]).not.toContain("aria-disabled");
  });

  it("says silenced by solo in text", () => {
    expect(html({ silencedBySolo: true })).toContain("silenced by solo");
    expect(html()).not.toContain("silenced by solo");
  });

  it("sets the track glow as a token reference, never a colour literal", () => {
    const h = html();
    expect(h).toContain("--track-glow:var(--glow-voice)");
    expect(h).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
  });
});

describe("DeskSlider position maths", () => {
  it("round-trips every Level stop", () => {
    for (let i = 0; i < LEVEL_STOPS; i++) {
      const v = i === 0 ? Number.NEGATIVE_INFINITY : -60 + (i - 1) * 0.5;
      expect(levelAtFraction(levelFraction(v))).toBe(v);
    }
    expect(levelFraction(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(levelFraction(6)).toBe(1);
  });

  it("maps Pan and Room_Send ends and centre", () => {
    expect(valueAtFraction("pan", 0)).toBe(-100);
    expect(valueAtFraction("pan", 0.5)).toBe(0);
    expect(valueAtFraction("pan", 1)).toBe(100);
    expect(fractionOf("send", 30)).toBeCloseTo(0.3);
  });
});

describe("DeskResetConfirm", () => {
  it("is a labelled dialog with Cancel and the reset action", () => {
    const h = renderToStaticMarkup(createElement(DeskResetConfirm, { onReset: noop, onCancel: noop }));
    expect(h).toContain("aria-labelledby");
    expect(h).toContain("Cancel");
    expect(h).toContain("Reset the desk");
  });
});
