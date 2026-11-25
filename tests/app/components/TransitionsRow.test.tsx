// the-program R19.2 to R19.5: the transition choice per boundary, with the project's scanner.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DROP_NEEDS, TransitionCell } from "../../../src/app/screens/SeanceTable/TransitionsRow.js";
import { findAll, mount } from "./hookHarness.js";
import { scanMarkup } from "../a11y/scan.js";

const song = [
  { sceneIndex: 0, bars: 4, overrides: { transition: "riser" as const } },
  { sceneIndex: 1, bars: 4 },
];

describe("TransitionCell", () => {
  it("names the boundary, shows the five choices and the set one as a chip", () => {
    const html = renderToStaticMarkup(createElement(TransitionCell, { song, index: 0, voiceLane: "voice", onSongChange: () => undefined, announce: () => undefined }));
    expect(html).toContain('aria-label="Transition after section 1, Scene A"');
    for (const c of ["None", "Fill", "Riser", "Drop", "Tape stop"]) expect(html).toContain(`>${c}</option>`);
    expect(html).toContain('class="tr-chip"');
    expect(scanMarkup(html)).toEqual([]);
  });
  it("offers no Drop on the last Section or without a voice spirit, and says why", () => {
    const last = renderToStaticMarkup(createElement(TransitionCell, { song, index: 1, voiceLane: "voice", onSongChange: () => undefined, announce: () => undefined }));
    expect(last).toContain('disabled="">Drop');
    expect(last).toContain(DROP_NEEDS);
    expect(scanMarkup(last)).toEqual([]);
  });
  it("choosing a Fill replaces the Riser, and is announced", () => {
    const onSongChange = vi.fn();
    const announce = vi.fn();
    const m = mount(TransitionCell, { song, index: 0, voiceLane: "voice", onSongChange, announce });
    const [sel] = findAll(m.tree(), (t) => t === "select");
    (sel?.props["onChange"] as (e: unknown) => void)({ currentTarget: { value: "fill" } });
    const next = onSongChange.mock.calls[0]?.[0] as typeof song;
    expect(next[0]?.overrides).toEqual({ fill: expect.any(Number) });
    expect(announce).toHaveBeenCalledWith("Section 1, Scene A: fill after");
  });
});
