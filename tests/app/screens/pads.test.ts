import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Pads } from "../../../src/app/screens/SeanceTable/Pads.js";

const render = (mapped: boolean) => renderToStaticMarkup(createElement(Pads, { mapped, onPlay: () => {} }));

describe("the chop pads", () => {
  it("renders 8 pads labelled with the keys A S D F J K L ;", () => {
    const html = render(true);
    const labels = [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
    expect(labels).toEqual(["A", "S", "D", "F", "J", "K", "L", ";"]);
  });

  it("enables the pads once slices are mapped", () => {
    expect(render(true)).not.toContain("disabled");
  });

  it("disables all 8 pads until slices are mapped", () => {
    expect(render(false).match(/disabled=""/g)).toHaveLength(8);
  });
});
