// The ribbon's button group must be able to shrink and wrap, and the phone-width rule must keep the
// buttons inside the ribbon's curved end. (jsdom does no layout, so this reads the stylesheet.)
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/app/screens/SeanceTable/seance.css", "utf8");

function rule(selector: string, from = 0): string {
  const start = css.indexOf(`${selector} {`, from);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start));
}

describe("ribbon buttons at narrow widths", () => {
  it("lets the button group wrap and shrink instead of spilling", () => {
    const r = rule(".st-ribbon-buttons");
    expect(r).toMatch(/flex-wrap:\s*wrap/);
    expect(r).toMatch(/min-width:\s*0/);
    expect(r).toMatch(/max-width:\s*100%/);
    expect(r).not.toMatch(/flex:\s*none/);
  });

  it("shrinks the toggles and pads the ribbon end at phone width", () => {
    const media = css.indexOf("@media (max-width: 40rem)");
    expect(media).toBeGreaterThanOrEqual(0);
    expect(rule(".st-ribbon", media)).toMatch(/padding:\s*0\.3rem 1rem 0\.3rem 1rem/);
    expect(rule(".st-ribbon .st-toggle", media)).toMatch(/min-width:\s*2\.75rem/);
  });
});
