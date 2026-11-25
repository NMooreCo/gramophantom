// The desk tabs (task 17.4 of song-builder, R13.2 and R13.3). The phone/desk split is CSS-only
// (no matchMedia in the app), so this reads the static markup and the stylesheets:
//   below 768 px: four tabs, one reported as selected, only the selected panel shown;
//   768 px and wider: the tab list is hidden and every panel, Synths and Dance card included, shows.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Table } from "../../../src/app/screens/SeanceTable/SeanceTable";

const dir = join(process.cwd(), "src", "app", "screens", "SeanceTable");
const css = readFileSync(join(dir, "seance.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

const record = {
  id: "r1",
  status: "cleared" as const,
  title: "T",
  artist: "A",
  year: 1925,
  stems: [{ kind: "voice", format: "mp3", bytes: 1, url: "/audio/r1/voice" }],
  withheld: [],
};
const page = renderToStaticMarkup(createElement(Table, { record }));
const tabsStart = page.indexOf('<div class="st-tabs"');
// The tab list alone, for counting its tabs; the whole page for the panels.
const tabList = page.slice(tabsStart, page.indexOf("</div>", tabsStart));
const html = page;

const TABS = [
  { id: "st-tab-pads", label: "Pads", panel: "st-pads-card", cls: "st-pads-card", data: "pads" },
  { id: "st-tab-roll", label: "Drum roll", panel: "st-roll-card", cls: "st-grid-card", data: "roll" },
  { id: "st-tab-synths", label: "Synths", panel: "st-synths-card", cls: "st-synths-card", data: "synths" },
  { id: "st-tab-dance", label: "Dance card", panel: "st-dance-card", cls: "st-dance-card", data: "dance" },
];

/** The text of the first block whose opening `@media` prelude matches, braces balanced. */
function mediaBlock(source: string, prelude: RegExp): string {
  const m = prelude.exec(source);
  if (!m) throw new Error(`no @media ${prelude}`);
  let i = source.indexOf("{", m.index);
  const start = i + 1;
  let depth = 0;
  for (; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(start, i);
  }
  throw new Error("unbalanced @media block");
}

/** Declarations of the rule(s) whose selector list contains `selector`, within `block`. */
function declarationsFor(block: string, selector: string): string[] {
  const out: string[] = [];
  for (const m of block.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (m[1] ?? "").split(",").map((s) => s.trim().replace(/\s+/g, " "));
    if (selectors.includes(selector)) out.push(m[2] ?? "");
  }
  return out;
}

describe("the desk tabs markup", () => {
  it("is a tablist of four named tabs, in order", () => {
    expect(html).toMatch(/<div class="st-tabs" role="tablist" aria-label="Instrument">/);
    const tabs = [...tabList.matchAll(/<button[^>]*role="tab"[^>]*>([^<]*)</g)];
    expect(tabs.map((m) => m[1])).toEqual(TABS.map((t) => t.label));
  });

  it("reports exactly one tab as selected, and starts on Pads", () => {
    const states = [...tabList.matchAll(/role="tab"[^>]*aria-selected="(true|false)"/g)].map((m) => m[1]);
    expect(states).toHaveLength(4);
    expect(states.filter((s) => s === "true")).toHaveLength(1);
    expect(html).toMatch(/id="st-tab-pads"[^>]*aria-selected="true"/);
    expect(html).toMatch(/<section class="st-desk"[^>]*data-tab="pads"/);
  });

  it("controls a panel that exists for every tab, so all four panels are in the markup", () => {
    for (const t of TABS) {
      expect(html).toMatch(new RegExp(`id="${t.id}"[^>]*aria-controls="${t.panel}"`));
      expect(html).toMatch(new RegExp(`class="st-card ${t.cls}" id="${t.panel}"`));
    }
  });

  it("wires each tab to a data-tab value that the stylesheet shows for exactly that panel", () => {
    const phone = mediaBlock(css, /@media \(max-width: 767px\)/);
    const hidden = declarationsFor(phone, ".st-desk[data-tab=\"pads\"] .st-grid-card");
    expect(hidden.join("")).toMatch(/display:\s*none/);
    for (const t of TABS) {
      for (const other of TABS) {
        const selector = `.st-desk[data-tab="${t.data}"] .${other.cls}`;
        const rules = declarationsFor(phone, selector);
        if (other.data === t.data) {
          expect(rules, selector).toEqual([]);
        } else if (t.data === "roll" && other.data === "pads") {
          // Pads and Drum roll are separate panels on a phone.
          expect(rules.join(""), selector).toMatch(/display:\s*none/);
        } else {
          expect(rules.join(""), selector).toMatch(/display:\s*none/);
        }
      }
    }
  });
});

describe("the desk tabs stylesheet", () => {
  it("hides the tab list by default and shows it only below 768 px", () => {
    const base = css.slice(0, css.search(/@media \(max-width: 767px\)/));
    expect(declarationsFor(base, ".st-tabs").join("")).toMatch(/display:\s*none/);
    const phone = mediaBlock(css, /@media \(max-width: 767px\)/);
    expect(declarationsFor(phone, ".st-tabs").join("")).toMatch(/display:\s*flex/);
  });

  it("shows every panel together at 768 px and wider: no rule outside the phone query hides a card", () => {
    const outside = css.replace(mediaBlock(css, /@media \(max-width: 767px\)/), "");
    expect(outside).not.toMatch(/\.st-desk\[data-tab/);
    for (const t of TABS) {
      expect(declarationsFor(outside, `.${t.cls}`).join("")).not.toMatch(/display:\s*none/);
    }
    const desk = declarationsFor(outside, ".st-desk").join("");
    expect(desk).toMatch(/display:\s*flex/);
    expect(desk).toMatch(/flex-wrap:\s*wrap/);
    expect(outside).not.toMatch(/@media \(min-width: 768px\)[^{]*\{[^}]*\.st-desk\[data-tab/);
  });

  it("uses the 767 px breakpoint and leaves no 720 px breakpoint in the séance table styles", () => {
    expect(css).toMatch(/@media \(max-width: 767px\)/);
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".css"))) {
      expect(readFileSync(join(dir, file), "utf8"), file).not.toMatch(/720px/);
    }
  });
});
