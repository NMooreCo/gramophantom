import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emptyPadStepRow } from "../../../src/app/audio/padStepRow.js";
import { nextPad, PadStepRow, padStepCellName } from "../../../src/app/screens/SeanceTable/PadStepRow.js";
import { scanMarkup } from "../a11y/scan.js";

const noop = () => {};
const render = (over: Partial<Parameters<typeof PadStepRow>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(PadStepRow, {
      row: emptyPadStepRow(),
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
    row[4] = 3;
    const html = render({ row });
    expect(html).toContain('aria-label="Pad 3 (D), step 5, on"');
    expect(html).toContain('aria-label="Step 1, empty"');
    expect(html.match(/class="psr-cell"/g)).toHaveLength(16);
    expect(padStepCellName(null, 15)).toBe("Step 16, empty");
  });

  it("marks the playing step and the filled steps", () => {
    const row = [...emptyPadStepRow()];
    row[0] = 1;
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

  it("cycles empty, 1 to 8, empty", () => {
    expect(nextPad(null)).toBe(1);
    expect(nextPad(7)).toBe(8);
    expect(nextPad(8)).toBeNull();
  });

  it("passes the accessibility scan in each state", () => {
    const row = [...emptyPadStepRow()];
    row[1] = 8;
    for (const over of [{}, { row, recordArmed: true, canUndo: true, playingStep: 1 }]) {
      expect(scanMarkup(render(over))).toEqual([]);
    }
  });
});
