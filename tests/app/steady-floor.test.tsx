// steady-floor: the phases, the shop floor view in each phase, the Tonight card's cut title and the label font's
// fallback faces.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ListItem } from "../../src/app/api/index.js";
import { arrivalsPhase } from "../../src/app/lib/featured.js";
import type { Load } from "../../src/app/lib/useLoad.js";
import {
  cratesSettled,
  SHELF_ERROR,
  SHELF_NONE,
  SHELF_WAITING,
  ShopFloorView,
  TONIGHT_NONE,
  TONIGHT_WAITING,
} from "../../src/app/screens/ShopFloor/ShopFloor.js";
import type { FeaturedInfo, ShopFloorViewProps } from "../../src/app/screens/ShopFloor/ShopFloor.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p: string): string => readFileSync(join(root, p), "utf8");
const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/'/g, "&#x27;").replace(/"/g, "&quot;");

const sealedRecord: ListItem = { id: "a-1", artist: "Test Artist", title: "Sealed Title", year: 1926, style: "Hot Jazz", status: "arriving", freeOn: "2027-01-01" };
const featured: FeaturedInfo = {
  id: "f-1",
  title: "A Very Long Featured Title That Will Not Fit On One Line Of The Tonight Card",
  performers: "Some Band",
  catalogShort: "123-D",
  catalog: "Label 123-D",
  recorded: "1925-04-01",
  crate: "blues",
  kinds: [],
};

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
const html = (over?: Partial<ShopFloorViewProps>): string => renderToStaticMarkup(createElement(ShopFloorView, props(over)));
const heroCopy = (out: string): string => out.slice(out.indexOf('class="hero-copy"') - 5, out.indexOf('class="hero-record-wrap"'));
const band = (out: string): string => out.slice(out.indexOf('<section class="arriving"'), out.indexOf("</section>", out.indexOf('<section class="arriving"')));

describe("arrivalsPhase (R2)", () => {
  it("is waiting before an answer, ready with records, none without, error on failure", () => {
    expect(arrivalsPhase({ state: "idle" })).toBe("waiting");
    expect(arrivalsPhase({ state: "loading" })).toBe("waiting");
    expect(arrivalsPhase({ state: "ready", value: { records: [1] } })).toBe("ready");
    expect(arrivalsPhase({ state: "ready", value: { records: [] } })).toBe("none");
    expect(arrivalsPhase({ state: "error" })).toBe("error");
  });
});

describe("cratesSettled (R1.7)", () => {
  const list: Load<{ crate: string; name: string; count: number }[]> = { state: "ready", value: [{ crate: "a", name: "A", count: 1 }, { crate: "b", name: "B", count: 1 }] };
  const ready: Load<ListItem[]> = { state: "ready", value: [] };
  it("waits for the crate list and every crate, and counts a failure as settled", () => {
    expect(cratesSettled({ state: "loading" }, {})).toBe(false);
    expect(cratesSettled({ state: "error" }, {})).toBe(true);
    expect(cratesSettled(list, { a: ready })).toBe(false);
    expect(cratesSettled(list, { a: ready, b: { state: "loading" } })).toBe(false);
    expect(cratesSettled(list, { a: ready, b: { state: "error" } })).toBe(true);
  });
});

describe("the hero while tonight's record is on its way (R1)", () => {
  const out = html({ featured: null, featuredPhase: "waiting", arrivals: { state: "loading" } });
  const copy = heroCopy(out);

  it("marks the copy busy and holds the two brass controls with dim, hidden, inert shapes", () => {
    expect(copy).toContain('aria-busy="true"');
    expect(copy).toContain('<span class="btn btn-brass btn-wait" aria-hidden="true">Hear it built</span>');
    expect(copy).toContain('<span class="btn btn-brass btn-wait" aria-hidden="true">Summon tonight');
    expect(copy).not.toMatch(/<button[^>]*>Hear it built/);
    expect(copy).not.toMatch(/<a [^>]*class="btn btn-brass"/);
    expect(copy).toContain(">Browse the crates</button>");
  });

  it("holds the Tonight card with the quiet line", () => {
    expect(copy).toContain('class="tonight tonight-quiet"');
    expect(copy).toContain(esc(TONIGHT_WAITING));
  });

  it("holds the arriving band, busy, with four dim sleeves and the quiet line, and the nav link", () => {
    const b = band(out);
    expect(b).toContain('aria-busy="true"');
    expect(b).toContain(esc(SHELF_WAITING));
    expect(b.match(/card-wait/g)?.length).toBe(4);
    expect(b).toContain('<ul class="sealed-grid" aria-hidden="true">');
    expect(out).toContain('<button type="button" class="nav-link">Arriving January 1</button>');
  });
});

describe("the hero with nothing to show (R1.5, R2.5)", () => {
  it("keeps the boxes with hidden shapes and the quiet lines, and nothing is busy", () => {
    const out = html({ featured: null, featuredPhase: "none", arrivals: { state: "ready", value: { year: 2027, records: [] } } });
    expect(out).not.toContain("aria-busy");
    expect(heroCopy(out)).toContain('<span class="btn btn-brass btn-gone" aria-hidden="true">Hear it built</span>');
    expect(heroCopy(out)).toContain(esc(TONIGHT_NONE));
    const b = band(out);
    expect(b).toContain(esc(SHELF_NONE));
    expect(b).toContain('class="sealed-grid shelf-gone"');
    expect(out).toContain('<button type="button" class="nav-link">Arriving January 1</button>');
  });

  it("without a phase, no featured record reads as none, as before this spec's container", () => {
    expect(heroCopy(html({ featured: null }))).toContain(esc(TONIGHT_NONE));
  });

  it("a failed arrivals request keeps the band with its quiet line and one Try again in the crates section", () => {
    const out = html({ arrivals: { state: "error" } });
    expect(band(out)).toContain(esc(SHELF_ERROR));
    expect(band(out)).not.toContain("Try again");
    expect(out.match(/>Try again</g)?.length).toBe(1);
  });
});

describe("the hero with tonight's record (R1.3, R1.4, R1.6)", () => {
  const out = html({ featured, featuredPhase: "ready" });
  const copy = heroCopy(out);

  it("shows the real controls and card, and nothing is busy", () => {
    expect(copy).not.toContain("aria-busy");
    expect(copy).toMatch(/<button[^>]*class="btn btn-brass"[^>]*>Hear it built<\/button>/);
    expect(copy).not.toContain("btn-wait");
    expect(copy).not.toContain("tonight-quiet");
  });

  it("keeps the full title in the cut heading's title and in the link", () => {
    expect(copy).toContain(`<h2 class="tonight-title" title="${featured.title}"><a href="#/record/f-1">${featured.title}</a></h2>`);
  });

  it("keeps a badge row even when the record has no spirits", () => {
    expect(copy).toContain('<div class="badges" aria-hidden="true"></div>');
  });
});

describe("the label font's fallback (R3.3)", () => {
  const fonts = read("src/app/styles/fonts.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const faces = [...fonts.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1] as string).filter((f) => f.includes('"Big Shoulders Fallback"'));

  it("has two local faces with size-adjust and metric overrides, and fetches nothing", () => {
    expect(faces).toHaveLength(2);
    for (const f of faces) {
      expect(f).toMatch(/src:\s*local\([^)]*\)(,\s*local\([^)]*\))*;/);
      expect(f).not.toContain("url(");
      for (const d of ["size-adjust", "ascent-override", "descent-override", "line-gap-override", "font-display: swap"]) expect(f).toContain(d);
    }
  });

  it("comes right after Big Shoulders Display in --font-label", () => {
    expect(read("src/app/styles/tokens.css")).toContain('--font-label: "Big Shoulders Display", "Big Shoulders Fallback",');
  });
});
