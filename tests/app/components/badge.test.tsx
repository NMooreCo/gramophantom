import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SpiritBadge } from "../../../src/app/components/SpiritBadge.js";

const render = (kind: string) => renderToStaticMarkup(createElement(SpiritBadge, { kind }));

describe("the spirit badge", () => {
  it("names voice and band as text", () => {
    expect(render("voice")).toContain("voice</span>");
    expect(render("band")).toContain("band</span>");
  });

  it("names an instrument by its plain name", () => {
    expect(render("instrument-bass-saxophone")).toContain("bass saxophone</span>");
  });

  it("hides the colour dot from assistive tech, so the text carries the meaning", () => {
    expect(render("voice")).toContain('class="spirit-dot" aria-hidden="true"');
  });

  it("takes its glow from a token variable, never a colour literal", () => {
    const html = render("voice");
    expect(html).toContain("var(--glow-voice)");
    expect(html).not.toMatch(/#[0-9a-f]{3,8}|rgb\(|hsl\(/i);
  });

  it("gives the same markup for the same kind", () => {
    expect(render("instrument-piano")).toBe(render("instrument-piano"));
  });
});
