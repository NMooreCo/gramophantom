// the-program R8, R10: the Chop_Panel's states, marker keys and actions, with the project's scanner.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { emptyBank } from "../../../src/app/audio/padBank.js";
import { equalSlices } from "../../../src/app/audio/slicing.js";
import { CHOP_PICK_STRETCH, ChopPanel } from "../../../src/app/screens/SeanceTable/ChopPanel.js";
import type { ChopPanelProps } from "../../../src/app/screens/SeanceTable/ChopPanel.js";
import type { UseChop } from "../../../src/app/screens/SeanceTable/useChop.js";
import { scanMarkup } from "../a11y/scan.js";
import { findAll, mount } from "./hookHarness.js";

function chop(over: Partial<UseChop> = {}): UseChop {
  const stretch = { lane: "voice", start: 14.9, end: 22.9 };
  const slices = equalSlices(stretch, 8);
  return {
    stretch,
    setStretch: vi.fn(),
    following: true,
    method: "equal-8",
    setMethod: vi.fn(),
    snap: true,
    setSnap: vi.fn(),
    outcome: { ok: true, slices },
    slices,
    addMarker: vi.fn(),
    removeMarker: vi.fn(),
    moveMarker: vi.fn(),
    ...over,
  };
}
function props(over: Partial<ChopPanelProps> = {}): ChopPanelProps {
  return {
    chop: chop(),
    lanes: [
      { kind: "voice", label: "voice", greyed: false },
      { kind: "band", label: "band", greyed: true },
    ],
    buffer: () => undefined,
    banks: [emptyBank("b1", "Bank A")],
    currentBank: 0,
    fillFrom: 0,
    onFillFrom: vi.fn(),
    onFill: vi.fn(),
    onAddBank: vi.fn(),
    onPreview: vi.fn(),
    message: "",
    ...over,
  };
}
const render = (p: ChopPanelProps) => renderToStaticMarkup(createElement(ChopPanel, p));

describe("ChopPanel", () => {
  it("shows the stretch, numbered markers as sliders, the methods and the actions", () => {
    const html = render(props());
    expect(html).toContain("voice · 14.90 to 22.90 s");
    expect(html.match(/role="slider"/g)).toHaveLength(7);
    expect(html).toContain('aria-label="Slice marker 1 at 15.90 seconds"');
    for (const m of ["Equal 8", "Equal 16", "Transients", "Beats", "By hand"]) expect(html).toContain(`>${m}</button>`);
    expect(html).toContain('aria-pressed="true">Equal 8');
    expect(html).toContain('aria-pressed="true">Snap to zero crossings');
    expect(html).toContain("Fill bank A from 1");
    expect(html).toContain("Add as new bank");
    expect(html).toContain('disabled="">band</option>');
    expect(scanMarkup(html)).toEqual([]);
  });
  it("with no stretch says why and disables the actions, names unchanged", () => {
    const empty = chop({ stretch: null, slices: [], outcome: { ok: false, reason: "no-stretch" } });
    const html = render(props({ chop: empty }));
    expect(html).toContain(CHOP_PICK_STRETCH);
    expect(html.match(/aria-disabled="true"/g)?.length).toBe(2);
    expect(html).toContain("Fill bank A from 1");
    expect(scanMarkup(html)).toEqual([]);
  });
  it("says when there are no beats or the slices will not all fit", () => {
    expect(render(props({ chop: chop({ slices: [], outcome: { ok: false, reason: "no-beats" } }) }))).toContain("No beats in this stretch");
    expect(render(props({ fillFrom: 12 }))).toContain("4 of 8 slices will not fit from pad 13.");
  });
  it("marker keys move, split and join; the buttons fill and add a bank", () => {
    const c = chop();
    const p = props({ chop: c });
    const m = mount(ChopPanel, p);
    const markers = findAll(m.tree(), (t, q) => q["role"] === "slider");
    const key = (i: number, k: string, shift = false) =>
      (markers[i]?.props["onKeyDown"] as (e: unknown) => void)({ key: k, shiftKey: shift, preventDefault: () => undefined });
    key(0, "ArrowRight");
    expect(c.moveMarker).toHaveBeenLastCalledWith(0, expect.closeTo(15.91, 6));
    key(0, "ArrowLeft", true);
    expect(c.moveMarker).toHaveBeenLastCalledWith(0, expect.closeTo(15.899, 6));
    key(2, "Delete");
    expect(c.removeMarker).toHaveBeenCalledWith(2);
    key(1, "Insert");
    expect(c.addMarker).toHaveBeenCalledWith(expect.closeTo(16.4, 6));
    const fill = findAll(m.tree(), (t, q) => t === "button" && q["className"] === "pb-btn cp-primary");
    (fill[0]?.props["onClick"] as () => void)();
    expect(p.onFill).toHaveBeenCalledWith(c.slices, "voice");
  });
});
