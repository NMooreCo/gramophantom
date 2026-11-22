import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emptyPattern, togglePattern } from "../../../src/app/audio/grid.js";
import { StepGrid } from "../../../src/app/screens/SeanceTable/StepGrid.js";

const render = (pattern = emptyPattern(), extra: { playingStep?: number | null; disabled?: boolean } = {}) =>
  renderToStaticMarkup(createElement(StepGrid, { pattern, playingStep: extra.playingStep ?? null, disabled: extra.disabled, onToggle: () => {} }));

describe("the step grid", () => {
  it("renders 80 cells (5 voices by 16 steps), all unpressed for an empty pattern", () => {
    const html = render();
    expect(html.match(/<button/g)).toHaveLength(80);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(80);
    expect(html).not.toContain('aria-pressed="true"');
  });

  it("labels cells by voice and 1-based step", () => {
    const html = render();
    expect(html).toContain('aria-label="Kick, step 3"');
    expect(html).toContain('aria-label="Clap, step 16"');
    expect(html).toContain('aria-label="Closed hat, step 1"');
  });

  it("reflects the pattern in aria-pressed, and only for the cells that are on", () => {
    const pattern = togglePattern(togglePattern(emptyPattern(), 0, 2), 4, 15);
    const html = render(pattern);
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Kick, step 3"/);
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Clap, step 16"/);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(2);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(78);
  });

  it("marks only the playing step's cells as current", () => {
    const html = render(emptyPattern(), { playingStep: 4 });
    expect(html.match(/aria-current="step"/g)).toHaveLength(5);
  });

  it("disables every cell when asked", () => {
    expect(render(emptyPattern(), { disabled: true }).match(/disabled=""/g)).toHaveLength(80);
  });
});
