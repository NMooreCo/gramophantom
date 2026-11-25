import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { emptyScene, SCENE_SLOTS } from "../../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../../src/app/audio/sceneModel.js";
import { SceneStrip } from "../../../src/app/screens/SeanceTable/SceneStrip.js";
import type { SceneStripProps } from "../../../src/app/screens/SeanceTable/SceneStrip.js";
import { scanMarkup } from "../a11y/scan.js";
import { button, click, findAll, mount, textOf } from "./hookHarness.js";

const used = (name: string) => ({
  ...emptyScene(name),
  lanes: { voice: { mute: true, solo: false, locked: false } },
});
const fullSlots = (): SceneSlot[] => Array.from({ length: SCENE_SLOTS }, (_, i) => used(`Take ${i}`));

const baseProps = (over: Partial<SceneStripProps> = {}): SceneStripProps => ({
  slots: [used("Intro"), ...Array.from({ length: SCENE_SLOTS - 1 }, () => null)],
  selected: 0,
  pending: null,
  canUndo: false,
  undoLabel: "",
  onSelect: () => {},
  onDuplicate: () => "done",
  onDuplicateInto: () => {},
  onRename: () => ({ ok: true }),
  onClear: () => {},
  onDelete: () => {},
  onUndo: () => {},
  ...over,
});
const html = (over: Partial<SceneStripProps> = {}): string =>
  renderToStaticMarkup(createElement(SceneStrip, baseProps(over)));
const tabs = (tree: unknown) => findAll(tree as never, (_t, p) => p["role"] === "tab");
const alertText = (tree: unknown): string =>
  findAll(tree as never, (_t, p) => p["role"] === "alert")
    .map((e) => textOf(e))
    .join("");
const typeName = (tree: unknown, value: string): void => {
  const [input] = findAll(tree as never, (t, p) => t === "input" && p["type"] === "text");
  (input!.props["onChange"] as (e: unknown) => void)({ target: { value } });
};
const submit = (tree: unknown): void => {
  const [form] = findAll(tree as never, (t) => t === "form");
  (form!.props["onSubmit"] as (e: unknown) => void)({ preventDefault: () => {} });
};
const key = (el: { props: Record<string, unknown> }, k: string): void =>
  (el.props["onKeyDown"] as (e: unknown) => void)({ key: k, preventDefault: () => {} });

describe("SceneStrip", () => {
  it("shows 8 tabs A to H and marks only the selected one", () => {
    const m = mount(SceneStrip, baseProps({ selected: 2 }));
    const t = tabs(m.tree());
    expect(t).toHaveLength(8);
    expect(t.map((e) => e.props["aria-label"]).join("|")).toBe(
      "Scene A, Intro|Scene B|Scene C|Scene D|Scene E|Scene F|Scene G|Scene H",
    );
    expect(t.map((e) => e.props["aria-selected"])).toEqual([false, false, true, false, false, false, false, false]);
    expect(t.map((e) => e.props["tabIndex"])).toEqual([-1, -1, 0, -1, -1, -1, -1, -1]);
  });

  it("moves the selection with the arrow keys, Home and End, wrapping at the ends", () => {
    const onSelect = vi.fn();
    const m = mount(SceneStrip, baseProps({ selected: 0, onSelect }));
    key(tabs(m.tree())[0]!, "ArrowRight");
    key(tabs(m.tree())[0]!, "ArrowLeft");
    key(tabs(m.tree())[3]!, "End");
    key(tabs(m.tree())[3]!, "Home");
    key(tabs(m.tree())[3]!, "x");
    expect(onSelect.mock.calls.map((c) => c[0])).toEqual([1, 7, 7, 0]);
  });

  it("shows a name such as <b>x</b> as text", () => {
    const out = html({ slots: [used("<b>x</b>"), ...Array.from({ length: 7 }, () => null)] });
    expect(out).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(out).not.toContain("<b>x</b>");
  });

  it("marks empty scenes and the scene waiting for the bar", () => {
    const m = mount(SceneStrip, baseProps({ pending: 1 }));
    const t = tabs(m.tree());
    expect(textOf(t[0]!.props.children)).not.toContain("empty");
    expect(textOf(t[1]!.props.children)).toContain("empty");
    expect(textOf(t[1]!.props.children)).toContain("waiting for the bar");
    expect(textOf(t[2]!.props.children)).not.toContain("waiting");
    expect(t[1]!.props["data-pending"]).toBe(true);
    expect(html({ slots: [emptyScene("Blank")] })).toContain("empty");
  });

  it("refuses a name that is too long and keeps the old one", () => {
    const onRename = vi.fn();
    const m = mount(SceneStrip, baseProps({ onRename }));
    click(button(m.tree(), "Rename"));
    typeName(m.tree(), "x".repeat(25));
    submit(m.tree());
    expect(onRename).not.toHaveBeenCalled();
    expect(alertText(m.tree())).toContain("at most 24 characters");
    expect(alertText(m.tree())).toContain("The old name stays.");
  });

  it("shows the reason when the caller refuses a name, and closes on success", () => {
    const onRename = vi
      .fn()
      .mockReturnValueOnce({ ok: false, reason: "empty" })
      .mockReturnValueOnce({ ok: true });
    const m = mount(SceneStrip, baseProps({ onRename }));
    click(button(m.tree(), "Rename"));
    typeName(m.tree(), "   ");
    submit(m.tree());
    expect(alertText(m.tree())).toContain("1 to 24 characters");
    typeName(m.tree(), "Verse");
    expect(alertText(m.tree())).toBe("");
    submit(m.tree());
    expect(onRename).toHaveBeenLastCalledWith("Verse");
    expect(findAll(m.tree(), (t) => t === "form")).toHaveLength(0);
  });

  it("closes the rename field on Cancel without renaming", () => {
    const onRename = vi.fn();
    const m = mount(SceneStrip, baseProps({ onRename }));
    click(button(m.tree(), "Rename"));
    click(button(m.tree(), "Cancel"));
    expect(findAll(m.tree(), (t) => t === "form")).toHaveLength(0);
    expect(onRename).not.toHaveBeenCalled();
  });

  it("duplicates straight away when a slot is free", () => {
    const onDuplicate = vi.fn(() => "done" as const);
    const onDuplicateInto = vi.fn();
    const m = mount(SceneStrip, baseProps({ onDuplicate, onDuplicateInto }));
    click(button(m.tree(), "Duplicate"));
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    expect(findAll(m.tree(), (_t, p) => p["aria-label"] === "Duplicate over which scene?")).toHaveLength(0);
    expect(onDuplicateInto).not.toHaveBeenCalled();
  });

  it("asks which scene to replace when full, changes nothing until one is picked, and Cancel backs out", () => {
    const onDuplicateInto = vi.fn();
    const onClear = vi.fn();
    const onDelete = vi.fn();
    const m = mount(
      SceneStrip,
      baseProps({ slots: fullSlots(), onDuplicate: () => "full", onDuplicateInto, onClear, onDelete }),
    );
    const asking = (): boolean =>
      findAll(m.tree(), (_t, p) => p["aria-label"] === "Duplicate over which scene?").length > 0;
    click(button(m.tree(), "Duplicate"));
    expect(asking()).toBe(true);
    expect(onDuplicateInto).not.toHaveBeenCalled();
    expect(onClear).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();

    click(button(m.tree(), "Cancel"));
    expect(asking()).toBe(false);
    expect(onDuplicateInto).not.toHaveBeenCalled();

    click(button(m.tree(), "Duplicate"));
    click(button(m.tree(), "Duplicate over Scene C, Take 2"));
    expect(onDuplicateInto).toHaveBeenCalledExactlyOnceWith(2);
    expect(asking()).toBe(false);
  });

  it("labels Undo with what it would undo and disables it when nothing can be undone", () => {
    expect(html({ canUndo: true, undoLabel: "delete" })).toContain("Undo delete");
    expect(html()).toMatch(/disabled=""[^>]*>Undo</);
  });

  it("passes the accessibility scan for an empty strip and a full one with a pending scene", () => {
    expect(scanMarkup(html())).toEqual([]);
    expect(scanMarkup(html({ slots: fullSlots(), selected: 3, pending: 4, canUndo: true, undoLabel: "clear" }))).toEqual(
      [],
    );
  });
});
