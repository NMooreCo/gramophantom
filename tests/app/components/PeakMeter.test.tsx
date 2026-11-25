// The Peak_Meter readout (mixing-desk task 12.1): "peak" caption, "—" while idle, live dB while playing.
// Validates: Requirements 11.3, 11.8, 11.10
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ARIA_METER_MS, bindMeterSink, METER_IDLE_TEXT, PeakMeter } from "../../../src/app/screens/SeanceTable/PeakMeter.js";

function rig(initialText = METER_IDLE_TEXT) {
  const attrs = new Map<string, string>([["aria-valuenow", "-60"], ["aria-valuetext", "no reading"]]);
  const css = new Map<string, string>();
  let time = 0;
  const el = {
    meter: {
      getAttribute: (n: string) => attrs.get(n) ?? null,
      setAttribute: (n: string, v: string) => void attrs.set(n, v),
      textContent: null as string | null,
      style: { getPropertyValue: (n: string) => css.get(n) ?? "", setProperty: (n: string, v: string) => void css.set(n, v) },
    },
    value: { textContent: initialText as string | null },
    overRow: { dataset: {} as Record<string, string | undefined> },
  };
  const b = bindMeterSink(el, () => time);
  return { el, attrs, b, at: (ms: number) => void (time = ms) };
}

describe("PeakMeter markup", () => {
  const h = renderToStaticMarkup(createElement(PeakMeter, { name: "Voice" }));
  it("shows a peak caption and an em dash before the first frame", () => {
    expect(h).toContain(">peak</span>");
    expect(h).toContain(`>${METER_IDLE_TEXT}</span>`);
    expect(h).not.toContain("-inf");
  });
  it("keeps role meter, its name, and says no reading", () => {
    expect(h).toContain('role="meter"');
    expect(h).toContain('aria-label="Voice peak"');
    expect(h).toContain('aria-valuetext="no reading"');
    expect(h).toContain('aria-valuenow="-60"');
  });
});

describe("bindMeterSink", () => {
  it("shows the dB text while playing and an em dash after idle()", () => {
    const r = rig();
    r.b.sink.set(-12, false);
    expect(r.el.value.textContent).toBe("-12.0 dB");
    r.b.sink.idle?.();
    expect(r.el.value.textContent).toBe(METER_IDLE_TEXT);
    r.b.dispose();
  });

  it("keeps -inf for a real silent frame while playing", () => {
    const r = rig();
    r.b.sink.set(Number.NEGATIVE_INFINITY, false);
    expect(r.el.value.textContent).toBe("-inf");
    expect(r.attrs.get("aria-valuetext")).toBe("minus infinity decibels");
    r.b.dispose();
  });

  it("writes no reading to aria-valuetext on idle, with a trailing write after the throttle", () => {
    const r = rig();
    r.at(5000);
    r.b.sink.set(-6, false);
    expect(r.attrs.get("aria-valuetext")).toBe("minus 6 decibels");
    r.at(5100);
    r.b.sink.idle?.(); // inside the 1 s window: held
    expect(r.attrs.get("aria-valuetext")).toBe("minus 6 decibels");
    r.at(5000 + ARIA_METER_MS);
    r.b.sink.idle?.(); // window over: written
    expect(r.attrs.get("aria-valuetext")).toBe("no reading");
    expect(r.attrs.get("aria-valuenow")).toBe("-60");
    r.b.dispose();
  });
});
