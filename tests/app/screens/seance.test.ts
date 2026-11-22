import { createElement, isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { emptyPattern } from "../../../src/app/audio/grid.js";
import type { TableState } from "../../../src/app/engine/tableCore.js";
import { EMPTY_MIX, PREVIEW_RIBBONS, toggleMute, toggleSolo, tracksOf } from "../../../src/app/lib/seance.js";
import { Desk } from "../../../src/app/screens/SeanceTable/Desk.js";
import { RibbonList } from "../../../src/app/screens/SeanceTable/Ribbons.js";
import { SeanceFrame, Table } from "../../../src/app/screens/SeanceTable/SeanceTable.js";
import type { SeanceView } from "../../../src/app/screens/SeanceTable/SeanceTable.js";
import { TABLE_FAILED_MESSAGE } from "../../../src/app/screens/SeanceTable/useTable.js";
import type { UseTable } from "../../../src/app/screens/SeanceTable/useTable.js";

const PREVIEW = { button: "Development preview: raise placeholder spirits", ribbons: PREVIEW_RIBBONS };
const NO_STEMS_MESSAGE = "This record\u2019s spirits haven\u2019t been separated yet.";

// Finds every <button> in an element tree, calling function components on the way down.
function buttons(node: ReactNode, found: ReactElement<Record<string, unknown>>[] = []): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) {
    for (const n of node) buttons(n, found);
  } else if (isValidElement<Record<string, unknown>>(node)) {
    if (node.type === "button") found.push(node);
    else if (typeof node.type === "function") buttons((node.type as (p: unknown) => ReactNode)(node.props), found);
    else buttons(node.props.children as ReactNode, found);
  }
  return found;
}

const button = (tree: ReactNode, label: string) => {
  const b = buttons(tree).find((x) => x.props["aria-label"] === label);
  if (b === undefined) throw new Error(`no button labelled ${label}`);
  return b;
};

describe("a record with no stems", () => {
  const record = { title: "Test Title", artist: "Test Artist", year: 1925 };

  it("says quietly that its spirits haven't been separated yet", () => {
    const html = renderToStaticMarkup(createElement(Table, { record, preview: undefined }));
    expect(html).toContain(NO_STEMS_MESSAGE);
    expect(html).not.toContain("st-ribbon");
    expect(html).not.toContain("Development preview");
  });

  it("says the same when the record lists only its original, clean and dust takes", () => {
    const stems = ["original", "clean", "dust"].map((kind) => ({ kind, format: "mp3", bytes: 1, url: `/audio/x/${kind}` }));
    const html = renderToStaticMarkup(createElement(Table, { record: { ...record, stems }, preview: undefined }));
    expect(html).toContain(NO_STEMS_MESSAGE);
  });

  it("offers the development preview only when it is allowed", () => {
    const html = renderToStaticMarkup(createElement(Table, { record, preview: PREVIEW }));
    expect(html).toContain("Development preview");
    expect(html).toContain(NO_STEMS_MESSAGE);
    expect(html).not.toContain("st-ribbon");
  });

  it("raises the real ribbons and no preview button for a record with stems", () => {
    const stems = [{ kind: "voice", format: "mp3", bytes: 1, url: "/audio/x/voice" }];
    const html = renderToStaticMarkup(createElement(Table, { record: { ...record, stems }, preview: PREVIEW }));
    expect(html).not.toContain(NO_STEMS_MESSAGE);
    expect(html).not.toContain("Development preview");
    expect(html).toContain('aria-label="Solo voice"');
  });
});

const stemsOf = (kinds: string[]) => kinds.map((kind) => ({ kind, format: "mp3", bytes: 1, url: `/audio/x/${kind}` }));
const countOf = (html: string, re: RegExp) => html.match(re)?.length ?? 0;

describe("a cleared record with voice and band", () => {
  const record = { id: "r1", status: "cleared" as const, title: "T", artist: "A", year: 1925, stems: stemsOf(["voice", "band"]) };
  const html = renderToStaticMarkup(createElement(Table, { record, preview: PREVIEW }));

  it("renders exactly two Track rows", () => {
    expect(countOf(html, /<li[^>]*class="st-ribbon/g)).toBe(2);
  });

  it("gives each row solo, mute and lock", () => {
    for (const name of ["voice", "band"]) {
      expect(html).toContain(`aria-label="Solo ${name}"`);
      expect(html).toContain(`aria-label="Mute ${name}"`);
      expect(html).toContain(`aria-label="Lock ${name} to the session tempo"`);
    }
    expect(countOf(html, /st-lock/g)).toBe(2);
  });

  it("raises no preview ribbons and no preview button", () => {
    expect(html).not.toContain("Development preview");
    expect(html).not.toContain("Solo piano");
  });

  it("links the desk to the export route", () => {
    expect(html).toContain('href="#/record/r1/export"');
    expect(html).toContain("Leave an offering");
  });
});

describe("the desk's offering link", () => {
  const record = { id: "r1", title: "T", artist: "A", year: 1925, stems: stemsOf(["voice"]) };

  it("is absent for a record that is not cleared", () => {
    const html = renderToStaticMarkup(createElement(Table, { record: { ...record, status: "arriving" as const } }));
    expect(html).not.toContain("Leave an offering");
    expect(html).not.toContain("/export");
  });

  it("is absent when the record has no id", () => {
    const { id: _id, ...rest } = record;
    const html = renderToStaticMarkup(createElement(Table, { record: { ...rest, status: "cleared" as const } }));
    expect(html).not.toContain("Leave an offering");
  });
});

describe("the frame around the table", () => {
  const table = vi.fn(() => null);
  const frame = (view: SeanceView) =>
    renderToStaticMarkup(createElement(SeanceFrame, { view, backTo: "#/record/r1", onRetry: () => {}, table }));

  it("says the record is not on the table, with no Track and no Summon, when it is missing", () => {
    const html = frame({ kind: "missing" });
    expect(html).toContain("not on the table");
    expect(html).not.toContain("st-ribbon");
    expect(html).not.toContain("Summon");
    expect(table).not.toHaveBeenCalled();
  });

  it("offers Try again when the shop could not be reached", () => {
    const html = frame({ kind: "error" });
    expect(html).toContain("Try again");
    expect(table).not.toHaveBeenCalled();
  });
});

describe("a Track marked unavailable", () => {
  const html = renderToStaticMarkup(
    createElement(RibbonList, {
      ribbons: tracksOf(stemsOf(["voice", "band"])),
      mix: EMPTY_MIX,
      statuses: { voice: "unavailable" as const },
      onSolo: () => {},
      onMute: () => {},
      onToggleLock: () => {},
    }),
  );

  it("shows the text Unavailable and disables solo, mute and lock for that row only", () => {
    expect(html).toContain("Unavailable");
    expect(countOf(html, /Unavailable/g)).toBe(1);
    for (const label of ["Solo voice", "Mute voice", "Lock voice to the session tempo"]) {
      expect(html).toMatch(new RegExp(`<button[^>]*aria-label="${label}"[^>]*disabled`));
    }
    expect(html).not.toMatch(/aria-label="Solo band"[^>]*disabled/);
  });
});

describe("the desk when the table failed to light", () => {
  const state: TableState = {
    playing: false,
    tempo: 90,
    mix: EMPTY_MIX,
    tracks: [],
    pattern: emptyPattern(),
    step: null,
    phrase: null,
    padsReady: false,
    padsBusy: false,
  };
  const table = {
    status: "failed",
    message: TABLE_FAILED_MESSAGE,
    retry: () => {},
    state,
    getBuffers: () => new Map(),
  } as unknown as UseTable;

  it("shows the failure message with a Try again control", () => {
    const html = renderToStaticMarkup(createElement(Desk, { recordId: "r1", cleared: true, table }));
    expect(html).toContain("The room would not light. Try again.");
    expect(html).toMatch(/<button[^>]*>Try again<\/button>/);
  });
});

describe("the ribbons' solo and mute buttons", () => {
  const props = { ribbons: PREVIEW_RIBBONS, mix: EMPTY_MIX, onSolo: () => {}, onMute: () => {} };

  it("are toggle buttons named for their stem, unpressed to begin with", () => {
    const html = renderToStaticMarkup(createElement(RibbonList, props));
    for (const name of ["voice", "band", "piano"]) {
      expect(html).toMatch(new RegExp(`<button[^>]*aria-pressed="false"[^>]*aria-label="Solo ${name}"`));
      expect(html).toMatch(new RegExp(`<button[^>]*aria-pressed="false"[^>]*aria-label="Mute ${name}"`));
    }
  });

  it("show a pressed state for the stem that is soloed or muted, and only that one", () => {
    const mix = toggleMute(toggleSolo(EMPTY_MIX, "voice"), "instrument-piano");
    const html = renderToStaticMarkup(createElement(RibbonList, { ...props, mix }));
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Solo voice"/);
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Mute piano"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="Mute voice"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="Solo piano"/);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(2);
  });

  it("dim the ribbons that would not be heard", () => {
    const mix = toggleSolo(EMPTY_MIX, "voice");
    const html = renderToStaticMarkup(createElement(RibbonList, { ...props, mix }));
    expect(html.match(/st-ribbon-quiet/g)).toHaveLength(2);
  });

  it("report the right stem when pressed", () => {
    const onSolo = vi.fn();
    const onMute = vi.fn();
    const tree = createElement(RibbonList, { ...props, onSolo, onMute });
    (button(tree, "Solo band").props.onClick as () => void)();
    (button(tree, "Mute piano").props.onClick as () => void)();
    expect(onSolo).toHaveBeenCalledExactlyOnceWith("band");
    expect(onMute).toHaveBeenCalledExactlyOnceWith("instrument-piano");
  });
});


