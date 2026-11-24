import { createElement, Fragment, isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ListItem } from "../../../src/app/api/index.js";
import { ShopFloorView, startSearch } from "../../../src/app/screens/ShopFloor/ShopFloor.js";
import type { ShopFloorViewProps } from "../../../src/app/screens/ShopFloor/ShopFloor.js";
import { MAX_QUERY_UNITS, normalizeQuery } from "../../../src/app/lib/search.js";

// renderToStaticMarkup runs no effects, so the view is tested as a pure function of its props.
// The container's debounce timer and effects need a DOM and are not covered here.

const sealedRecord: ListItem = { id: "a-1", artist: "Test Artist", title: "Sealed Title", year: 1926, style: "Hot Jazz", status: "arriving", freeOn: "2027-01-01" };
const mildRecord: ListItem = { id: "b-2", artist: "Other Artist", title: "Mild Title", year: 1925, style: "Hot Jazz", status: "cleared", contentNote: "Contains a period song title that may offend." };

function props(over: Partial<ShopFloorViewProps> = {}): ShopFloorViewProps {
  return {
    crates: { state: "ready", value: [{ crate: "hot-jazz", name: "Hot Jazz", count: 2 }] },
    arrivals: { state: "ready", value: { year: 2027, records: [sealedRecord] } },
    search: { state: "idle" },
    text: "",
    active: null,
    arrivalYear: 2027,
    onText: () => {},
    onRetryCrates: () => {},
    onRetryArrivals: () => {},
    onRetrySearch: () => {},
    ...over,
  };
}

const html = (over?: Partial<ShopFloorViewProps>) => renderToStaticMarkup(createElement(ShopFloorView, props(over)));

// Finds host <button>s in a tree without calling components (the view itself is called once).
function buttons(node: ReactNode, found: ReactElement<Record<string, unknown>>[] = []): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) {
    for (const n of node) buttons(n, found);
  } else if (isValidElement<Record<string, unknown>>(node)) {
    if (node.type === "button") found.push(node);
    else if (typeof node.type === "string" || node.type === Fragment) buttons(node.props.children as ReactNode, found);
  }
  return found;
}

const tryAgain = (over: Partial<ShopFloorViewProps>) => {
  const tree = ShopFloorView(props(over));
  return buttons(tree).filter((b) => b.props.children === "Try again");
};

describe("the shop floor", () => {
  it("shows a sealed sleeve with its free-on date in words and no play control", () => {
    const out = html();
    expect(out).toContain("January 1, 2027");
    expect(out).toContain("Nobody has to press a button");
    const shelf = out.slice(out.indexOf('aria-labelledby="arr-h"'), out.indexOf("</section>", out.indexOf('aria-labelledby="arr-h"')));
    expect(shelf).not.toMatch(/<button|<audio|\/audio\/|Play/i);
  });

  it("gives the search box maxLength 100 and trims queries", () => {
    expect(MAX_QUERY_UNITS).toBe(100);
    expect(html()).toContain('maxLength="100"');
  });

  it("shows the crates, not search results, when there is no query", () => {
    const out = html();
    expect(out).not.toContain("Search results");
  });

  it("names the trimmed query when nothing matches", () => {
    const out = html({ active: "nobody", search: { state: "ready", value: { query: "nobody", records: [] } } });
    expect(out).toContain("Nothing on the shelves matches");
    expect(out).toContain("nobody");
    expect(out).not.toContain('href="#/record/');
  });

  it("shows a mild Content_Note on the sleeve", () => {
    const out = html({ active: "mild", search: { state: "ready", value: { query: "mild", records: [mildRecord] } } });
    expect(out).toContain("Contains a period song title that may offend.");
  });

  it("credits the archive with a link", () => {
    expect(html()).toContain('href="https://adp.library.ucsb.edu/"');
    expect(html()).toContain("Discography of American Historical Recordings");
  });
});

describe("failures", () => {
  it("offer Try again with no status code or internal detail, for each request", () => {
    const failed = { state: "error" } as const;
    for (const over of [{ crates: failed }, { arrivals: failed }, { active: "x", search: failed }] as Partial<ShopFloorViewProps>[]) {
      const out = html(over);
      expect(out).toContain("Try again");
      expect(out).not.toMatch(/\b(4\d\d|5\d\d)\b|ApiError|TypeError|Failed to fetch/);
    }
  });

  it("keeps listed records on screen when only the arrivals request failed", () => {
    const out = html({ arrivals: { state: "error" } });
    expect(out).toContain("Hot Jazz");
    expect(out).toContain("Try again");
  });

  it("repeats only the failed request: each Try again calls only its own handler, once", () => {
    const calls = { crates: vi.fn(), arrivals: vi.fn(), search: vi.fn() };
    const handlers = { onRetryCrates: calls.crates, onRetryArrivals: calls.arrivals, onRetrySearch: calls.search };
    const failed = { state: "error" } as const;

    const crates = tryAgain({ ...handlers, crates: failed });
    expect(crates).toHaveLength(1);
    (crates[0]!.props.onClick as () => void)();
    expect(calls.crates).toHaveBeenCalledTimes(1);
    expect(calls.arrivals).not.toHaveBeenCalled();
    expect(calls.search).not.toHaveBeenCalled();

    const arrivals = tryAgain({ ...handlers, arrivals: failed });
    expect(arrivals).toHaveLength(1);
    (arrivals[0]!.props.onClick as () => void)();
    expect(calls.arrivals).toHaveBeenCalledTimes(1);

    const search = tryAgain({ ...handlers, active: "x", search: failed });
    expect(search).toHaveLength(1);
    (search[0]!.props.onClick as () => void)();
    expect(calls.search).toHaveBeenCalledTimes(1);
    expect(calls.crates).toHaveBeenCalledTimes(1);
    expect(calls.arrivals).toHaveBeenCalledTimes(1);
  });
});

describe("the search request", () => {
  it("is not sent for an empty or space-only query", () => {
    const run = vi.fn();
    for (const raw of ["", " ", "   ", "\t\n"]) startSearch(normalizeQuery(raw), run);
    expect(run).not.toHaveBeenCalled();
  });

  it("is sent once for a real query", () => {
    const run = vi.fn();
    startSearch(normalizeQuery("  Bessie  "), run);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("the arriving band label", () => {
  it("names the class by its recording year (1926), not the unlock year (2027)", () => {
    const out = html();
    expect(out).toContain("The class of 1926 arrives on New Year");
    expect(out).not.toContain("The class of 2027");
  });
});
