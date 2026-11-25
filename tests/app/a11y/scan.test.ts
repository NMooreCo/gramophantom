import { describe, expect, it } from "vitest";
import { scanMarkup } from "./scan.js";

const rules = (html: string) => scanMarkup(html).map((v) => v.rule);

describe("a11y scan: names resolve", () => {
  it("accepts every supported naming route", () => {
    const html = [
      '<button aria-label="Play"></button>',
      '<button>Stop</button>',
      '<button title="Eject"></button>',
      '<button><img alt="Pause" src="x"/></button>',
      '<button><span aria-label="Mute"></span></button>',
      '<span id="n">Volume</span><div role="slider" aria-labelledby="n"></div>',
      '<a href="#/x">Open</a>',
      '<label for="q">Search</label><input id="q" type="search"/>',
      "<label>Name <input type=\"text\"/></label>",
      '<label for="s">Kind</label><select id="s"></select>',
      '<input type="hidden"/>',
      '<dialog aria-label="Export"></dialog>',
      '<div role="dialog" aria-labelledby="t"><h2 id="t">Offering</h2></div>',
    ].join("");
    expect(scanMarkup(html)).toEqual([]);
  });
});

describe("a11y scan: each rule fires on planted markup", () => {
  it("nameless button", () => {
    expect(rules("<button></button>")).toEqual(["nameless-control"]);
    expect(rules('<button><svg aria-hidden="true"></svg></button>')).toEqual(["nameless-control"]);
  });
  it("nameless link", () => {
    expect(rules('<a href="#/x"></a>')).toEqual(["nameless-control"]);
  });
  it("nameless input", () => {
    expect(rules('<input type="text"/>')).toEqual(["nameless-control"]);
    expect(rules('<label for="other">Other</label><input id="q" type="text"/>')).toEqual(["nameless-control"]);
  });
  it("nameless select", () => {
    expect(rules("<select></select>")).toEqual(["nameless-control"]);
  });
  it.each(["slider", "checkbox", "switch", "button"])("nameless role=%s", (role) => {
    expect(rules(`<div role="${role}" aria-checked="false"></div>`)).toContain("nameless-control");
  });
  it("aria-labelledby pointing at nothing does not name", () => {
    expect(rules('<div role="slider" aria-labelledby="missing"></div>')).toEqual(["nameless-control"]);
  });
  it("chip without aria-pressed or aria-checked", () => {
    expect(rules('<button class="chip">All</button>')).toEqual(["toggle-state"]);
    expect(rules('<button class="chip" aria-pressed="false">All</button>')).toEqual([]);
  });
  it("toggle and checkbox row without state", () => {
    expect(rules('<button class="mute-toggle">Mute</button>')).toEqual(["toggle-state"]);
    expect(rules('<div class="checkbox-row" role="checkbox" aria-label="Voice"></div>')).toContain("toggle-state");
    expect(rules('<div role="switch" aria-label="Loop" aria-checked="true"></div>')).toEqual([]);
  });
  it("a native checkbox needs no aria state", () => {
    expect(rules('<label><input type="checkbox"/> Voice</label>')).toEqual([]);
  });
  it("tab without aria-selected, and nameless tab", () => {
    expect(rules('<div role="tab">A</div>')).toEqual(["tab-state"]);
    expect(rules('<div role="tab" aria-selected="false">A</div>')).toEqual([]);
    expect(rules('<div role="tab" aria-selected="false"></div>')).toEqual(["nameless-control"]);
  });
  it("checkable cell without aria-checked", () => {
    expect(rules('<button role="checkbox" aria-label="C4, step 1, off"></button>')).toEqual(["toggle-state", "checkable-state"]);
    expect(rules('<button role="checkbox" aria-label="C4, step 1, off" aria-checked="false"></button>')).toEqual([]);
  });
  it("nameless dialog", () => {
    expect(rules("<dialog open=\"\">Hello</dialog>")).toEqual(["nameless-dialog"]);
    expect(rules('<div role="dialog">Hello</div>')).toEqual(["nameless-dialog"]);
  });
  it("ignores aria-hidden subtrees", () => {
    expect(rules('<div aria-hidden="true"><button></button></div>')).toEqual([]);
  });
});
