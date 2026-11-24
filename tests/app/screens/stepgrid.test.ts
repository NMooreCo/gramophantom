import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emptyPattern, togglePattern } from "../../../src/app/audio/grid.js";
import { StepGrid } from "../../../src/app/screens/SeanceTable/StepGrid.js";

const render = (pattern = emptyPattern(), extra: { playingStep?: number | null; disabled?: boolean } = {}) =>
  renderToStaticMarkup(createElement(StepGrid, { pattern, playingStep: extra.playingStep ?? null, disabled: extra.disabled, onToggle: () => {} }));

describe("the step grid", () => {
  it("renders 80 checkbox cells (5 voices by 16 steps), all off for an empty pattern", () => {
    const html = render();
    expect(html.match(/<button/g)).toHaveLength(80);
    expect(html.match(/role="checkbox"/g)).toHaveLength(80);
    expect(html.match(/aria-checked="false"/g)).toHaveLength(80);
    expect(html).not.toContain('aria-checked="true"');
  });

  it("names cells by voice, 1-based step and state", () => {
    const html = render();
    expect(html).toContain('aria-label="Kick, step 5, off"');
    expect(html).toContain('aria-label="Clap, step 16, off"');
    expect(html).toContain('aria-label="Closed hat, step 1, off"');
  });

  it("reflects the pattern in aria-checked and a check mark, only for the cells that are on", () => {
    const pattern = togglePattern(togglePattern(emptyPattern(), 0, 2), 4, 15);
    const html = render(pattern);
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="Kick, step 3, on"/);
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="Clap, step 16, on"/);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(2);
    expect(html.match(/data-on="true"/g)).toHaveLength(2);
  });

  it("groups steps in four beats, each with its number as text", () => {
    const html = render();
    for (const n of [1, 2, 3, 4]) expect(html).toContain(`role="group" aria-label="Beat ${n}"`);
    expect(html.match(/class="sg-beat-number">[1-4]</g)).toHaveLength(4);
  });

  it("splits the 16 steps into two row blocks of 8 steps, beats 1-2 and 3-4, 40 cells each", () => {
    const html = render();
    const halves = html.split('class="sg-half"').slice(1);
    expect(halves).toHaveLength(2);
    for (const [h, beats] of [[0, [1, 2]], [1, [3, 4]]] as const) {
      for (const n of beats) expect(halves[h]).toContain(`aria-label="Beat ${n}"`);
      expect(halves[h]!.match(/class="sg-cell"/g)).toHaveLength(40);
    }
    expect(halves[0]).toContain("step 8, off");
    expect(halves[1]).toContain("step 9, off");
  });

  it("marks only the playing step's cells as current", () => {
    const html = render(emptyPattern(), { playingStep: 4 });
    expect(html.match(/aria-current="step"/g)).toHaveLength(5);
  });

  it("marks no column when stopped", () => {
    expect(render()).not.toContain("aria-current");
  });

  it("disables every cell when asked", () => {
    expect(render(emptyPattern(), { disabled: true }).match(/disabled=""/g)).toHaveLength(80);
  });
});
