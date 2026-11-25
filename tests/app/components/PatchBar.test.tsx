import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { libraryOf } from "../../../src/app/audio/patchLibrary.js";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary.js";
import { exportPatchFile } from "../../../src/app/audio/patchSchema.js";
import {
  PATCH_FILE_NAME,
  PATCH_IMPORT_REFUSALS,
  PatchBar,
} from "../../../src/app/screens/SeanceTable/PatchBar.js";
import type { PatchBarProps } from "../../../src/app/screens/SeanceTable/PatchBar.js";
import { scanMarkup } from "../a11y/scan.js";
import { button, click, findAll, mount, textOf } from "./hookHarness.js";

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

  describe("export and import", () => {
    const IMPORT_LABEL = "Choose a patch file to import";
    const choose = async (m: ReturnType<typeof mount>, text: string): Promise<void> => {
      const [input] = findAll(m.tree(), (t, p) => t === "input" && p["aria-label"] === IMPORT_LABEL);
      const file = new File([text], "patches.json", { type: "application/json" });
      (input!.props["onChange"] as (e: unknown) => void)({ currentTarget: { files: [file], value: "x" } });
      await new Promise((r) => setTimeout(r, 0));
    };
    const status = (m: ReturnType<typeof mount>): string =>
      textOf(findAll(m.tree(), (_t, p) => p["role"] === "status")[0]);

    it("exports only the user's patches under the patch file name", () => {
      const download = vi.fn();
      const announce = vi.fn();
      const m = mount(PatchBar, baseProps({ download, announce }));
      click(button(m.tree(), "Export patches"));
      expect(download).toHaveBeenCalledTimes(1);
      const [fileName, value] = download.mock.calls[0]!;
      expect(fileName).toBe(PATCH_FILE_NAME);
      expect(fileName).toBe("gramophantom-patches.json");
      const names = (value as { patches: { name: string }[] }).patches.map((p) => p.name);
      expect(names).toEqual(["Mine"]);
      expect(announce).toHaveBeenCalledWith(`Exported 1 patch to ${PATCH_FILE_NAME}.`);
    });

    it("refuses a file that is not JSON, says so, and changes nothing", async () => {
      const onLibraryChange = vi.fn();
      const announce = vi.fn();
      const m = mount(PatchBar, baseProps({ onLibraryChange, announce }));
      await choose(m, "not json at all");
      expect(onLibraryChange).not.toHaveBeenCalled();
      expect(status(m)).toBe(PATCH_IMPORT_REFUSALS["not-json"]);
      expect(announce).toHaveBeenCalledWith(PATCH_IMPORT_REFUSALS["not-json"]);
    });

    it("refuses a JSON file of the wrong format", async () => {
      const onLibraryChange = vi.fn();
      const m = mount(PatchBar, baseProps({ onLibraryChange }));
      await choose(m, JSON.stringify({ format: "something-else", schemaVersion: 1, patches: [] }));
      expect(onLibraryChange).not.toHaveBeenCalled();
      expect(status(m)).toBe(PATCH_IMPORT_REFUSALS["wrong-format"]);
    });

    it("says so when the file cannot be read", async () => {
      const onLibraryChange = vi.fn();
      const readFile = vi.fn().mockRejectedValue(new Error("nope"));
      const m = mount(PatchBar, baseProps({ onLibraryChange, readFile }));
      await choose(m, "{}");
      expect(onLibraryChange).not.toHaveBeenCalled();
      expect(status(m)).toBe(PATCH_IMPORT_REFUSALS.unreadable);
    });

    it("adds a good import and renames a clashing name with ' 2'", async () => {
      const onLibraryChange = vi.fn();
      const m = mount(PatchBar, baseProps({ onLibraryChange }));
      const differing = FACTORY_PRESETS.find((p) => JSON.stringify(p.patch.params) !== JSON.stringify(preset.patch.params))!;
      const other = { ...user("x", "Mine").patch, params: { ...differing.patch.params } };
      await choose(m, JSON.stringify(exportPatchFile([other])));
      expect(onLibraryChange).toHaveBeenCalledTimes(1);
      const [entries, selectId] = onLibraryChange.mock.calls[0]!;
      expect(selectId).toBe("user-1");
      expect((entries as LibraryEntry[]).map((e) => e.patch.name)).toEqual(["Mine", "Mine 2"]);
      expect(status(m)).toContain("Added 1 patch");
    });
  });

  it("passes the accessibility scan for a user patch and a factory preset", () => {
    expect(scanMarkup(html())).toEqual([]);
    expect(scanMarkup(html({ entry: factoryEntry, userEntries: [] }))).toEqual([]);
  });
});
