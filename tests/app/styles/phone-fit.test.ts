// Phone-width fit (song-builder Requirement 22.5 and 22.6): the Patch select shrinks into its
// panel and the melodic roll scrolls inside its own box at 360 px.

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MelodicRoll } from "../../../src/app/screens/SeanceTable/MelodicRoll.js";
import type { SynthPart } from "../../../src/app/audio/rollNotes.js";

const dir = "src/app/screens/SeanceTable/";
const read = (name: string): string => readFileSync(`${dir}${name}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(css: string, selector: string): Map<string, string> {
  const out = new Map<string, string>();
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    const selectors = (m[1] ?? "").split(",").map((s) => s.trim());
    if (!selectors.includes(selector)) continue;
    for (const decl of (m[2] ?? "").split(";")) {
      const i = decl.indexOf(":");
      if (i > 0) out.set(decl.slice(0, i).trim(), decl.slice(i + 1).trim());
    }
  }
  return out;
}

const synth = read("synthpanel.css");
const roll = read("melodicroll.css");
const seance = read("seance.css");

describe("phone fit at 360 px", () => {
  it("the Patch select fills its field and can shrink below its option text", () => {
    const select = rule(synth, "select.sp-input");
    expect(select.get("width")).toBe("100%");
    expect(select.get("max-width")).toBe("100%");
    expect(select.get("min-width")).toBe("0");
  });

  it("every ancestor of the select can shrink", () => {
    for (const [css, sel] of [
      [synth, ".sp-field"],
      [synth, ".sp-row"],
      [synth, ".sp-part"],
      [synth, ".sp"],
      [seance, ".st-card"],
      [seance, ".st-synths-card"],
    ] as const) {
      expect(rule(css, sel).get("min-width"), sel).toBe("0");
    }
    for (const sel of [".sp-field", ".sp-row", ".sp-part", ".sp"]) {
      expect(rule(synth, sel).get("max-width"), sel).toBe("100%");
    }
  });

  it("the melodic roll scrolls sideways inside its own box", () => {
    const scroll = rule(roll, ".mr-scroll");
    expect(scroll.get("overflow-x")).toBe("auto");
    expect(scroll.get("max-width")).toBe("100%");
    expect(scroll.get("min-width")).toBe("0");
    expect(rule(roll, ".mr").get("min-width")).toBe("0");
  });

  it("the grid keeps 44 px cells and sticks its row labels to the left edge", () => {
    expect(rule(roll, ".mr-grid").get("width")).toBe("max-content");
    const cell = rule(roll, ".mr-cell");
    expect(cell.get("min-width")).toBe("44px");
    expect(cell.get("min-height")).toBe("44px");
    // The labels sit inside the grid so the roving-tabindex grid stays one grid; sticky keeps them
    // visible while the cells scroll under them.
    const label = rule(roll, ".mr-label");
    expect(label.get("position")).toBe("sticky");
    expect(label.get("left")).toBe("0");
  });
});

describe("melodic roll markup", () => {
  const part: SynthPart = {
    patchId: "sampler-candle-stub",
    volume: 80,
    mute: false,
    snapMode: "chromatic",
    bars: 1,
    notes: [],
  };
  const html = renderToStaticMarkup(
    createElement(MelodicRoll, {
      part,
      octaveBase: 60,
      onChange: () => {},
      onOctave: () => {},
      announce: () => {},
    }),
  );

  it("has one scroll box (a region) that contains the grid, apart from the octave and velocity bars", () => {
    const scrollAt = html.indexOf('class="mr-scroll"');
    expect(scrollAt).toBeGreaterThan(-1);
    expect(html.slice(scrollAt, scrollAt + 120)).toContain('role="region"');
    expect(html.match(/class="mr-scroll"/g)).toHaveLength(1);
    // Buttons outside the grid (octave, velocity) are not inside the scroll box.
    expect(html.indexOf("Octave down")).toBeLessThan(scrollAt);
    expect(html.indexOf("Note velocity")).toBeGreaterThan(html.indexOf("</div></div>", scrollAt));
  });

  it("the row labels are sticky cells of the grid, not the scroll box itself", () => {
    expect(html).toContain('class="mr-label"');
    expect(html).not.toContain('class="mr-scroll mr-label"');
    expect(html.indexOf('class="mr-grid"')).toBeGreaterThan(html.indexOf('class="mr-scroll"'));
    expect(html.indexOf('class="mr-label"')).toBeGreaterThan(html.indexOf('class="mr-grid"'));
  });
});
