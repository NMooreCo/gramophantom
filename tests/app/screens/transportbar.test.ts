import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TransportBar, nudgedTempo } from "../../../src/app/screens/SeanceTable/TransportBar.js";
import type { TransportBarProps } from "../../../src/app/screens/SeanceTable/TransportBar.js";

const base: TransportBarProps = {
  ready: true,
  playing: false,
  tempo: 90,
  loop: false,
  volume: 0.5,
  onPlay: () => {},
  onStop: () => {},
  onTempo: () => {},
  onLoop: () => {},
  onVolume: () => {},
  recordId: "r1",
  cleared: true,
};
const render = (over: Partial<TransportBarProps> = {}) =>
  renderToStaticMarkup(createElement(TransportBar, { ...base, ...over }));

describe("the transport bar", () => {
  it("names every control and shows the tempo", () => {
    const html = render();
    expect(html).toContain(">Play<");
    expect(html).toContain('aria-label="Decrease tempo by 1 BPM"');
    expect(html).toContain('aria-label="Increase tempo by 1 BPM"');
    expect(html).toContain("Tap tempo");
    expect(html).toContain('value="90"');
    expect(html).toContain('aria-label="Master volume"');
    expect(html).toMatch(/type="range"[^>]*min="0"[^>]*max="100"|min="0"[^>]*max="100"[^>]*type="range"/);
    expect(html).toContain('value="50"');
  });

  it("reports loop as a pressed toggle and shows Stop while playing", () => {
    const html = render({ loop: true, playing: true });
    expect(html).toMatch(/aria-pressed="true"[^>]*>Loop</);
    expect(html).toContain(">Stop<");
  });

  it("links to the export sheet only for a cleared record with an id", () => {
    expect(render()).toContain('href="#/record/r1/export"');
    expect(render({ cleared: false })).not.toContain("Leave an offering");
    expect(render({ recordId: undefined })).not.toContain("Leave an offering");
  });

  it("disables the controls until the engine is ready", () => {
    expect(render({ ready: false })).toMatch(/<button[^>]*class="st-play"[^>]*disabled=""[^>]*>.*>Play</);
  });
});

describe("nudgedTempo", () => {
  it("moves by 1 BPM and leaves the value unchanged at the range edge", () => {
    expect(nudgedTempo(90, 1)).toBe(91);
    expect(nudgedTempo(90, -1)).toBe(89);
    expect(nudgedTempo(180, 1)).toBeNull();
    expect(nudgedTempo(60, -1)).toBeNull();
  });
});
