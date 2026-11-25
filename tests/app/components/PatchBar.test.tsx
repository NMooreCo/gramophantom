import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { libraryOf } from "../../../src/app/audio/patchLibrary.js";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary.js";
import { PatchBar } from "../../../src/app/screens/SeanceTable/PatchBar.js";
import type { PatchBarProps } from "../../../src/app/screens/SeanceTable/PatchBar.js";
import { scanMarkup } from "../a11y/scan.js";
import { button, click, findAll, mount } from "./hookHarness.js";

const preset = FACTORY_PRESETS[0]!;
const user = (id: string, name: string): LibraryEntry => ({
  id,
  factory: false,
  patch: { name, engine: preset.patch.engine, schemaVersion: 1, params: { ...preset.patch.params } },
});
const factoryEntry = libraryOf([])[0]!;

const baseProps = (over: Partial<PatchBarProps> = {}): PatchBarProps => {
  const mine = user("user-1", "Mine");
  return {
    entry: mine,
    userEntries: [mine],
    scenes: [],
    onLibraryChange: () => {},
    announce: () => {},
    ...over,
  };
};
const html = (over: Partial<PatchBarProps> = {}): string =>
  renderToStaticMarkup(createElement(PatchBar, baseProps(over)));
const typeName = (tree: unknown, value: string): void => {
  const [input] = findAll(tree as never, (t, p) => t === "input" && p["type"] === "text");
  (input!.props["onChange"] as (e: unknown) => void)({ target: { value } });
};
const asking = (tree: unknown, label: string): boolean =>
  findAll(tree as never, (_t, p) => p["aria-label"] === label).length > 0;

describe("PatchBar", () => {
  it("asks before replacing another patch with the same name", () => {
    const mine = user("user-1", "Mine");
    const other = user("user-2", "Other");
    const onLibraryChange = vi.fn();
    const m = mount(PatchBar, baseProps({ entry: other, userEntries: [mine, other], onLibraryChange }));
    typeName(m.tree(), "Mine");
    click(button(m.tree(), "Save patch"));
    expect(onLibraryChange).not.toHaveBeenCalled();
    expect(asking(m.tree(), "Replace Mine?")).toBe(true);

    click(button(m.tree(), "Cancel"));
    expect(onLibraryChange).not.toHaveBeenCalled();
    expect(asking(m.tree(), "Replace Mine?")).toBe(false);

    click(button(m.tree(), "Save patch"));
    click(button(m.tree(), "Replace"));
    expect(onLibraryChange).toHaveBeenCalledTimes(1);
    const [entries, selectId] = onLibraryChange.mock.calls[0]!;
    expect(selectId).toBe("user-1");
    expect(entries).toHaveLength(2);
  });

  it("saves a patch under its own unchanged name without asking", () => {
    const onLibraryChange = vi.fn();
    const announce = vi.fn();
    const m = mount(PatchBar, baseProps({ onLibraryChange, announce }));
    click(button(m.tree(), "Save patch"));
    expect(asking(m.tree(), "Replace Mine?")).toBe(false);
    expect(onLibraryChange).toHaveBeenCalledTimes(1);
    const [entries, selectId] = onLibraryChange.mock.calls[0]!;
    expect(selectId).toBe("user-1");
    expect(entries).toHaveLength(1);
    expect(announce).toHaveBeenCalledWith("Saved Mine.");
  });

  it("saves an edit to a factory preset as a new patch", () => {
    const onLibraryChange = vi.fn();
    const m = mount(PatchBar, baseProps({ entry: factoryEntry, userEntries: [], onLibraryChange }));
    click(button(m.tree(), "Save patch"));
    expect(onLibraryChange.mock.calls[0]![0]).toHaveLength(1);
  });

  it("shows a patch name such as <b>x</b> as text", () => {
    const out = html({ entry: user("user-1", "<b>x</b>"), userEntries: [user("user-1", "<b>x</b>")] });
    expect(out).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(out).not.toContain("<b>x</b>");
  });

  it("marks factory presets and disables Delete for them", () => {
    const out = html({ entry: factoryEntry, userEntries: [] });
    expect(out).toContain("Factory preset");
    expect(out).toMatch(/disabled=""[^>]*>Delete</);
    expect(html()).toContain("Your patch");
  });

  it("warns with the scenes that use a patch before deleting it", () => {
    const onLibraryChange = vi.fn();
    const m = mount(
      PatchBar,
      baseProps({ scenes: [{ name: "Scene A", parts: [{ patchId: "user-1" }] }], onLibraryChange }),
    );
    click(button(m.tree(), "Delete"));
    expect(onLibraryChange).not.toHaveBeenCalled();
    expect(asking(m.tree(), "Delete Mine?")).toBe(true);
    click(button(m.tree(), "Delete anyway"));
    expect(onLibraryChange).toHaveBeenCalledTimes(1);
  });

  it("refuses an empty or over-long name", () => {
    const m = mount(PatchBar, baseProps());
    typeName(m.tree(), "x".repeat(33));
    expect(button(m.tree(), "Save patch").props["disabled"]).toBe(true);
    typeName(m.tree(), "   ");
    expect(button(m.tree(), "Save patch").props["disabled"]).toBe(true);
  });

  it("passes the accessibility scan for a user patch and a factory preset", () => {
    expect(scanMarkup(html())).toEqual([]);
    expect(scanMarkup(html({ entry: factoryEntry, userEntries: [] }))).toEqual([]);
  });
});
