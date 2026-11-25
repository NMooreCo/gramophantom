import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emptyPadStepRow } from "../../../src/app/audio/padStepRow.js";
import { nextPad, PadStepRow, padStepCellName } from "../../../src/app/screens/SeanceTable/PadStepRow.js";
import { scanMarkup } from "../a11y/scan.js";

const noop = () => {};
// the-program: cells hold Pad_Refs into the Project's banks; the name and lettering carry the bank letter.
const BANKS = [
  { id: "b1", name: "Bank A", pads: Array.from({ length: 16 }, () => null) },
  { id: "b2", name: "Bank B", pads: Array.from({ length: 16 }, () => null) },
];
const ref = (bank: string, pad: number) => ({ bank, pad });
const render = (over: Partial<Parameters<typeof PadStepRow>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(PadStepRow, {
      row: emptyPadStepRow(),
      banks: BANKS,
      onSet: noop,
      recordArmed: false,
      canUndo: false,
      onRecord: noop,
      onUndoTake: noop,
      ...over,
    }),
  );

describe("PadStepRow", () => {
  it("names every step as on or empty", () => {
    const row = [...emptyPadStepRow()];
    row[4] = ref("b2", 10);
    const html = render({ row });
    expect(html).toContain('aria-label="Bank B pad 11 (D), step 5, on"');
    expect(html).toContain('aria-label="Step 1, empty"');
    expect(html.match(/class="psr-cell"/g)).toHaveLength(16);
    expect(padStepCellName(BANKS, null, 15)).toBe("Step 16, empty");
    // A cell whose bank was deleted reads as empty.
    expect(padStepCellName(BANKS, ref("b9", 0), 2)).toBe("Step 3, empty");
  });

  it("marks the playing step and the filled steps", () => {
    const row = [...emptyPadStepRow()];
    row[0] = ref("b1", 0);
    const html = render({ row, playingStep: 2 });
    expect(html).toContain('data-on="true"');
    expect(html).toContain('aria-current="step"');
    expect(html.match(/data-playing="true"/g)).toHaveLength(1);
  });

  it("reports the Record toggle's pressed state", () => {
    expect(render({ recordArmed: false })).toContain('aria-pressed="false"');
    expect(render({ recordArmed: true })).toContain('aria-pressed="true"');
  });

  it("keeps the Undo take name when disabled", () => {
    const off = render({ canUndo: false });
    expect(off).toMatch(/<button[^>]*disabled=""[^>]*>Undo take<\/button>/);
    expect(render({ canUndo: true })).not.toMatch(/disabled=""[^>]*>Undo take/);
  });

  it("cycles the current bank: empty, pad 1 to 16, empty", () => {
    expect(nextPad(null, "b1")).toEqual(ref("b1", 0));
    expect(nextPad(ref("b1", 6), "b1")).toEqual(ref("b1", 7));
    expect(nextPad(ref("b1", 15), "b1")).toBeNull();
    expect(nextPad(ref("b2", 3), "b1")).toEqual(ref("b1", 0));
  });

  it("passes the accessibility scan in each state", () => {
    const row = [...emptyPadStepRow()];
    row[1] = ref("b1", 7);
    for (const over of [{}, { row, recordArmed: true, canUndo: true, playingStep: 1 }]) {
      expect(scanMarkup(render(over))).toEqual([]);
    }
  });
});
