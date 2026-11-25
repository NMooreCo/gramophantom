// The Patch_Browser (Requirement 20.11 to 20.13, 20.15, 20.16). Runs in the node harness (no DOM, no
// effects). "Audition stops the earlier one" lives in engine/audition.ts and is tested in
// tests/app/engine/audition.test.ts; here the browser is checked to call onAudition once per press.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { libraryOf } from "../../../src/app/audio/patchLibrary.js";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary.js";
import { ENGINE_NAMES } from "../../../src/app/audio/mutatePatch.js";
import { PatchBrowser } from "../../../src/app/screens/SeanceTable/PatchBrowser.js";
import type { PatchBrowserProps } from "../../../src/app/screens/SeanceTable/PatchBrowser.js";
import { scanMarkup } from "../a11y/scan.js";
import { button, click, findAll, mount, textOf } from "./hookHarness.js";

const preset = FACTORY_PRESETS[0]!;
const user = (id: string, name: string): LibraryEntry => ({
  id,
  factory: false,
  patch: { name, engine: preset.patch.engine, schemaVersion: 1, params: { ...preset.patch.params } },
});
const props = (over: Partial<PatchBrowserProps> = {}): PatchBrowserProps => ({
  userEntries: [user("user-1", "Mine"), user("user-2", "Other")],
  currentId: "user-1",
  scenes: [],
  onLibraryChange: () => {},
  onAudition: () => ({ ok: true }),
  onStopAudition: () => {},
  onClose: () => {},
  announce: () => {},
  ...over,
});
const status = (tree: unknown): string =>
  textOf(findAll(tree as never, (_t, p) => p["role"] === "status")[0]);
const has = (tree: unknown, label: string): boolean =>
  findAll(tree as never, (_t, p) => p["aria-label"] === label).length > 0;
const typeName = (tree: unknown, value: string): void => {
  const [input] = findAll(tree as never, (t, p) => t === "input" && p["type"] === "text");
  (input!.props["onChange"] as (e: unknown) => void)({ target: { value } });
};

describe("PatchBrowser", () => {
  it("groups by engine under its name and marks every factory preset", () => {
    const m = mount(PatchBrowser, props());
    const headings = findAll(m.tree(), (t) => t === "h3").map(textOf);
    expect(headings.length).toBeGreaterThan(1);
    expect(new Set(headings).size).toBe(headings.length);
    for (const h of headings) expect(Object.values(ENGINE_NAMES)).toContain(h);

    const rows = findAll(m.tree(), (t, p) => t === "li" && p["className"] === "pbr-row");
    const factoryRows = rows.filter((r) => r.props["data-factory"] === true);
    expect(factoryRows).toHaveLength(FACTORY_PRESETS.length);
    for (const r of factoryRows) expect(textOf(r)).toContain("Factory");
    const userRows = rows.filter((r) => r.props["data-factory"] === false);
    expect(userRows).toHaveLength(2);
    for (const r of userRows) expect(textOf(r)).not.toContain("Factory");

    // Within a group the factory presets come first.
    const group = findAll(m.tree(), (t, p) => t === "section" && p["aria-label"] === ENGINE_NAMES[preset.patch.engine])[0]!;
    const flags = findAll(group, (t, p) => t === "li" && p["className"] === "pbr-row").map((r) => r.props["data-factory"]);
    expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));
  });

  it("offers Audition and Duplicate on a factory row but no Rename or Delete", () => {
    const m = mount(PatchBrowser, props({ userEntries: [] }));
    const name = preset.patch.name;
    expect(has(m.tree(), `Audition ${name}`)).toBe(true);
    expect(has(m.tree(), `Duplicate ${name}`)).toBe(true);
    expect(has(m.tree(), `Rename ${name}`)).toBe(false);
    expect(has(m.tree(), `Delete ${name}`)).toBe(false);
  });

  it("shows a name such as <b>x</b> as text", () => {
    const out = renderToStaticMarkup(
      createElement(PatchBrowser, props({ userEntries: [user("user-1", "<b>x</b>")] })),
    );
    expect(out).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(out).not.toContain("<b>x</b>");
  });

  it("calls onAudition once per press, in order, with the row's patch", () => {
    const onAudition = vi.fn(() => ({ ok: true as const }));
    const announce = vi.fn();
    const m = mount(PatchBrowser, props({ onAudition, announce }));
    click(button(m.tree(), "Audition Mine"));
    expect(onAudition).toHaveBeenCalledTimes(1);
    click(button(m.tree(), "Audition Other"));
    expect(onAudition).toHaveBeenCalledTimes(2);
    expect(onAudition.mock.calls.map((c) => (c as unknown as [{ name: string }])[0].name)).toEqual(["Mine", "Other"]);
    expect(announce).toHaveBeenLastCalledWith("Auditioning Other.");
  });

  it("shows and announces 'Pick a phrase first' when there is no phrase", () => {
    const announce = vi.fn();
    const m = mount(PatchBrowser, props({ onAudition: () => ({ ok: false, message: "Pick a phrase first" }), announce }));
    click(button(m.tree(), "Audition Mine"));
    expect(status(m.tree())).toBe("Pick a phrase first");
    expect(announce).toHaveBeenCalledWith("Pick a phrase first");
  });

  it("refuses a rename that clashes with another patch of the engine, and changes nothing", () => {
    const onLibraryChange = vi.fn();
    const m = mount(PatchBrowser, props({ onLibraryChange }));
    click(button(m.tree(), "Rename Other"));
    typeName(m.tree(), "Mine");
    click(button(m.tree(), "Rename to this"));
    expect(onLibraryChange).not.toHaveBeenCalled();
    expect(status(m.tree())).toContain("already called Mine");
    expect(has(m.tree(), "Rename Other")).toBe(true);
  });

  it("renames to a free name", () => {
    const onLibraryChange = vi.fn();
    const m = mount(PatchBrowser, props({ onLibraryChange }));
    click(button(m.tree(), "Rename Other"));
    typeName(m.tree(), "Third");
    click(button(m.tree(), "Rename to this"));
    expect(onLibraryChange).toHaveBeenCalledTimes(1);
    const entries = onLibraryChange.mock.calls[0]![0] as LibraryEntry[];
    expect(entries.map((e) => e.patch.name)).toEqual(["Mine", "Third"]);
  });

  it("deletes an unused patch at once", () => {
    const onLibraryChange = vi.fn();
    const m = mount(PatchBrowser, props({ onLibraryChange }));
    click(button(m.tree(), "Delete Other"));
    expect(onLibraryChange).toHaveBeenCalledTimes(1);
    expect((onLibraryChange.mock.calls[0]![0] as LibraryEntry[]).map((e) => e.id)).toEqual(["user-1"]);
  });

  it("asks before deleting a used patch, and Cancel changes nothing", () => {
    const onLibraryChange = vi.fn();
    const scenes = [{ name: "Scene A", parts: [{ patchId: "user-2" }] }];
    const m = mount(PatchBrowser, props({ onLibraryChange, scenes }));
    click(button(m.tree(), "Delete Other"));
    expect(onLibraryChange).not.toHaveBeenCalled();
    expect(has(m.tree(), "Delete Other?")).toBe(true);
    expect(status(m.tree())).toBe("Other is used in Scene A. Delete it anyway?");

    click(button(m.tree(), "Cancel"));
    expect(onLibraryChange).not.toHaveBeenCalled();
    expect(has(m.tree(), "Delete Other?")).toBe(false);

    click(button(m.tree(), "Delete Other"));
    click(button(m.tree(), "Delete anyway"));
    expect(onLibraryChange).toHaveBeenCalledTimes(1);
  });

  it("Duplicate adds a copy", () => {
    const onLibraryChange = vi.fn();
    const m = mount(PatchBrowser, props({ onLibraryChange }));
    click(button(m.tree(), "Duplicate Mine"));
    expect((onLibraryChange.mock.calls[0]![0] as LibraryEntry[])).toHaveLength(3);
  });

  it("Escape (the dialog's cancel) closes, and the Close button closes", () => {
    const onClose = vi.fn();
    const m = mount(PatchBrowser, props({ onClose }));
    const dialog = findAll(m.tree(), (t) => t === "dialog")[0]!;
    const preventDefault = vi.fn();
    (dialog.props["onCancel"] as (e: unknown) => void)({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    click(button(m.tree(), "Close"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("is a named dialog and passes the accessibility scan", () => {
    const out = renderToStaticMarkup(createElement(PatchBrowser, props()));
    expect(out).toContain("Patch browser");
    expect(scanMarkup(out)).toEqual([]);
    expect(libraryOf([]).length).toBeGreaterThan(0);
  });
});
