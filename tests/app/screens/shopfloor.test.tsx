import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Arrivals, CrateSummary, ListItem } from "../../../src/app/api/index.js";
import { ShopFloorView } from "../../../src/app/screens/ShopFloor/ShopFloor.js";
import type { ShopFloorViewProps } from "../../../src/app/screens/ShopFloor/ShopFloor.js";
import type { ChipState } from "../../../src/app/lib/chips.js";
import type { UseSpirits } from "../../../src/app/lib/useSpirits.js";
import { scanMarkup } from "../a11y/scan.js";

const crates: CrateSummary[] = [
  { crate: "blues", name: "Blues", count: 2 },
  { crate: "hot-jazz", name: "Hot Jazz", count: 1 },
];
const item = (id: string, title: string, extra: Partial<ListItem> = {}): ListItem => ({
  id,
  artist: "Test Artist",
  title,
  year: 1925,
  style: "Blues",
  status: "cleared",
  ...extra,
});
const records = {
  blues: { state: "ready", value: [item("a", "Alpha"), item("b", "Beta")] },
  "hot-jazz": { state: "ready", value: [item("c", "Gamma", { style: "Hot Jazz" })] },
} as const;
const sealed: Arrivals = {
  year: 2027,
  records: [item("s", "Sealed Song", { status: "arriving", freeOn: "2027-01-01", year: 1926 })],
};

function spiritsOf(kinds: Record<string, readonly string[]>): UseSpirits {
  return {
    snapshot: { cache: new Map(), total: 0, done: 0, outstanding: false },
    kindsOf: (id) => kinds[id],
    observe: () => () => {},
    checkAll: () => {},
  };
}

function render(extra: Partial<ShopFloorViewProps> = {}): string {
  const props: ShopFloorViewProps = {
    crates: { state: "ready", value: crates },
    arrivals: { state: "ready", value: sealed },
    search: { state: "idle" },
    text: "",
    active: null,
    arrivalYear: 2027,
    crateRecords: records,
    onText: () => {},
    onRetryCrates: () => {},
    onRetryArrivals: () => {},
    onRetrySearch: () => {},
    ...extra,
  };
  return renderToStaticMarkup(createElement(ShopFloorView, props));
}

/** The pressed state of each chip, by its text. */
function chipStates(html: string): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  const group = /<div class="chips crate-chips"[\s\S]*?<div class="chips spirit-chips"[\s\S]*?<\/div>/.exec(html)?.[0] ?? "";
  for (const m of group.matchAll(/<button[^>]*?aria-pressed="(true|false)"[^>]*>([^<]*)<\/button>/g)) out[m[2] as string] = m[1];
  return out;
}

describe("shop floor chips", () => {
  it("reports aria-pressed on every chip, with All pressed by default", () => {
    const states = chipStates(render());
    expect(states).toEqual({
      "Every crate": "true",
      Blues: "false",
      "Hot Jazz": "false",
      "Has a voice": "false",
      "Has a band": "false",
      "Single instruments": "false",
    });
  });

  it("reflects a pressed crate chip and a pressed stem chip, and unpresses All", () => {
    const chips: ChipState = { crate: "blues", stems: ["voice"] };
    const states = chipStates(render({ chips, spirits: spiritsOf({ a: ["voice"] }) }));
    expect(states["Every crate"]).toBe("false");
    expect(states["Blues"]).toBe("true");
    expect(states["Hot Jazz"]).toBe("false");
    expect(states["Has a voice"]).toBe("true");
    expect(states["Has a band"]).toBe("false");
  });
});

describe("shop floor spirit badges", () => {
  it("shows a badge for each published kind and none for other kinds", () => {
    const html = render({ spirits: spiritsOf({ a: ["voice", "instrument-piano"] }) });
    const kinds = [...html.matchAll(/data-kind="([^"]*)"/g)].map((m) => m[1]);
    expect(kinds).toEqual(["voice", "instrument-piano"]);
    expect(html).toContain("piano");
    expect(html).not.toContain('data-kind="band"');
  });

  it("shows no badge list for a record whose kinds are unknown or empty", () => {
    expect(render({ spirits: spiritsOf({}) })).not.toContain("spirit-badge");
    expect(render({ spirits: spiritsOf({ a: [] }) })).not.toContain('aria-label="Spirits"');
  });

  it("shows no badges at all without a spirits cache", () => {
    expect(render()).not.toContain("spirit-badge");
  });
});

describe("shop floor previews", () => {
  it("puts a Preview button on each cleared sleeve and none on the sealed sleeve", () => {
    const html = render();
    const buttons = [...html.matchAll(/aria-label="(Preview [^"]*)"/g)].map((m) => m[1]);
    expect(buttons).toEqual(["Preview Alpha for 15 seconds", "Preview Beta for 15 seconds", "Preview Gamma for 15 seconds"]);
    expect(html).toContain("Sealed Song");
    expect(html).not.toContain("Preview Sealed Song");
  });

  it("has no Preview button when only sealed records are shown", () => {
    const html = render({ crateRecords: {}, crates: { state: "ready", value: [] } });
    expect(html).toContain("Sealed Song");
    expect(html).not.toContain("preview-btn");
  });
});

describe("shop floor accessibility scan", () => {
  it("passes on the full shop floor", () => {
    expect(scanMarkup(render({ spirits: spiritsOf({ a: ["voice", "band"], b: ["instrument-cornet"] }) }))).toEqual([]);
  });

  it("passes with a stem chip pressed and with search results", () => {
    const chips: ChipState = { crate: null, stems: ["band"] };
    const html = render({
      chips,
      text: "alpha",
      active: "alpha",
      search: { state: "ready", value: { query: "alpha", records: [item("a", "Alpha")] } },
      spirits: spiritsOf({ a: ["band"] }),
    });
    expect(scanMarkup(html)).toEqual([]);
  });

  it("passes on the loading and failure states", () => {
    expect(scanMarkup(render({ crates: { state: "loading" } }))).toEqual([]);
    expect(scanMarkup(render({ crates: { state: "error" } }))).toEqual([]);
  });
});

describe("shop floor listening room (song-sharing 9.3, 9.4, 9.6)", () => {
  it("shows no Listening_Room heading, section or placeholder with the empty featured list, and keeps the other sections", () => {
    const out = render({ featuredSongIds: [] });
    expect(out).not.toMatch(/listening/i);
    expect(out).not.toContain("Made in the shop");
    expect(out).toContain('class="hero"');
    expect(out).toContain('id="arriving"');
    expect(out).toContain('id="crates"');
    expect(out).toContain('id="why-free"');
    // The sections stay adjacent: nothing sits between the arriving band and the crates.
    expect(out).toMatch(/<\/section><section class="crates" id="crates"/);
  });
});
