import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ListItem } from "../../../src/app/api/index.js";
import { Sleeve } from "../../../src/app/components/Sleeve.js";

const record = (extra: Partial<ListItem> = {}): ListItem => ({
  id: "rec-1",
  artist: "Test Artist",
  title: "Test Title",
  year: 1925,
  style: "blues",
  status: "cleared",
  ...extra,
});
const render = (r: ListItem, crate = "blues") => renderToStaticMarkup(createElement(Sleeve, { record: r, crate }));
const label = (html: string) => /aria-label="([^"]*)"/.exec(html)?.[1];

describe("the sleeve", () => {
  it("names the full title, artist and year in its accessible name", () => {
    const html = render(record());
    expect(html).toContain('role="img"');
    expect(label(html)).toBe("Test Title, Test Artist, 1925");
  });

  it("keeps the full text in the name even when the title is very long", () => {
    const title = "A ".repeat(80).trim();
    expect(label(render(record({ title })))).toContain(title);
  });

  it("draws identical markup for the same id and crate", () => {
    expect(render(record())).toBe(render(record()));
  });

  it("still draws a sleeve with a missing artist", () => {
    const html = render(record({ artist: "" }));
    expect(label(html)).toBe("Test Title, 1925");
    expect(html).not.toContain("sleeve-artist");
  });

  it("still draws a sleeve with a missing year", () => {
    const html = render(record({ year: 0 }));
    expect(label(html)).toBe("Test Title, Test Artist");
    expect(html).not.toContain("sleeve-year");
  });

  it("falls back to the default crate colour for an unknown or empty crate", () => {
    for (const crate of ["no-such-crate", ""]) {
      const html = render(record(), crate);
      expect(html).toContain("var(--crate-default)");
      expect(html).toContain("<svg");
    }
  });

  it("uses the crate's token colour for a known crate", () => {
    expect(render(record(), "blues")).toContain("var(--crate-blues)");
  });

  it("contains no img element", () => {
    expect(render(record())).not.toMatch(/<img/i);
    expect(render(record({ status: "arriving", freeOn: "2027-01-01" }))).not.toMatch(/<img/i);
  });
});
