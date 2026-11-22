import { createElement, isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_MIX, PREVIEW_RIBBONS, toggleMute, toggleSolo } from "../../../src/app/lib/seance.js";
import { RibbonList } from "../../../src/app/screens/SeanceTable/Ribbons.js";
import { Table } from "../../../src/app/screens/SeanceTable/SeanceTable.js";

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


