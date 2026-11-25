// The Patch bar's version controls (Requirement 20): Mutate, the amount, Save as new version, and
// opening and closing the Patch browser. The node harness runs no effects and attaches no refs, so
// the "Patch browser" button's ref is given a fake with a focus spy, and the browser (a child
// component) is reached through the element the Patch bar renders, as starter-wiring.test.tsx does.
import { describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { libraryOf } from "../../../src/app/audio/patchLibrary.js";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary.js";
import { ENGINE_NAMES } from "../../../src/app/audio/mutatePatch.js";
import { PatchBar } from "../../../src/app/screens/SeanceTable/PatchBar.js";
import type { PatchBarProps } from "../../../src/app/screens/SeanceTable/PatchBar.js";
import { PatchBrowser } from "../../../src/app/screens/SeanceTable/PatchBrowser.js";
import { button, click, findAll, mount, textOf } from "./hookHarness.js";
import type { Props } from "./hookHarness.js";

const preset = FACTORY_PRESETS[0]!;
const mine: LibraryEntry = {
  id: "user-1",
  factory: false,
  patch: { name: "Mine", engine: preset.patch.engine, schemaVersion: 1, params: { ...preset.patch.params } },
};

const props = (over: Partial<PatchBarProps> = {}): PatchBarProps => ({
  entry: mine,
  userEntries: [mine],
  scenes: [],
  onLibraryChange: () => {},
  announce: () => {},
  onMutate: () => {},
  ...over,
});

const amountRadio = (tree: ReactNode, value: string): ReactElement<Props> =>
  findAll(tree, (t, p) => t === "input" && p["type"] === "radio" && p["value"] === value)[0]!;

/** Finds the first element of any type (host or component) that has the given prop. */
function withProp(node: ReactNode, prop: string): ReactElement<Props> | undefined {
  if (node === null || node === undefined || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = withProp(n, prop);
      if (hit) return hit;
    }
    return undefined;
  }
  const el = node as ReactElement<Props>;
  if (el.props?.[prop] !== undefined && typeof el.type !== "string") return el;
  return withProp(el.props?.children, prop);
}

describe("Mutate and Save as new version", () => {
  it("Mutate changes the controls and announces the amount; Small is the default", () => {
    const onMutate = vi.fn();
    const announce = vi.fn();
    const m = mount(PatchBar, props({ onMutate, announce }));
    expect(amountRadio(m.tree(), "small").props["checked"]).toBe(true);
    expect(amountRadio(m.tree(), "medium").props["checked"]).toBe(false);
    click(button(m.tree(), "Mutate"));
    expect(onMutate).toHaveBeenCalledTimes(1);
    expect(onMutate.mock.calls[0]![0]).not.toEqual(mine.patch.params);
    expect(announce).toHaveBeenCalledWith("Mutated, small");
  });

  it("the amount can be changed, and the next press counts the seed up", () => {
    const onMutate = vi.fn();
    const announce = vi.fn();
    const m = mount(PatchBar, props({ onMutate, announce }));
    (amountRadio(m.tree(), "wild").props["onChange"] as () => void)();
    expect(amountRadio(m.tree(), "wild").props["checked"]).toBe(true);
    click(button(m.tree(), "Mutate"));
    click(button(m.tree(), "Mutate"));
    expect(announce).toHaveBeenLastCalledWith("Mutated, wild");
    expect(onMutate.mock.calls[0]![0]).not.toEqual(onMutate.mock.calls[1]![0]);
  });

  it("a Factory_Preset stays unchanged after Mutate", () => {
    const factory = libraryOf([])[0]!;
    const before = JSON.stringify(factory.patch);
    const onLibraryChange = vi.fn();
    const m = mount(PatchBar, props({ entry: factory, userEntries: [], onLibraryChange }));
    click(button(m.tree(), "Mutate"));
    expect(JSON.stringify(factory.patch)).toBe(before);
    expect(FACTORY_PRESETS[0]!.patch.params).toEqual(factory.patch.params);
    expect(onLibraryChange).not.toHaveBeenCalled();
  });

  it("Save as new version names the Patch and selects it", () => {
    const onLibraryChange = vi.fn();
    const announce = vi.fn();
    const m = mount(PatchBar, props({ onLibraryChange, announce }));
    click(button(m.tree(), "Save as new version"));
    expect(onLibraryChange).toHaveBeenCalledTimes(1);
    const [entries, selectId] = onLibraryChange.mock.calls[0]! as [LibraryEntry[], string];
    expect(entries).toHaveLength(2);
    const added = entries.find((e) => e.id === selectId)!;
    expect(added.id).not.toBe("user-1");
    expect(added.patch.name).toContain(ENGINE_NAMES[mine.patch.engine]);
    expect(added.patch.name).not.toBe("Mine");
    expect(announce).toHaveBeenCalledWith(`Saved ${added.patch.name}`);
  });

  it("a second version gets a different name from the first", () => {
    const onLibraryChange = vi.fn();
    const m = mount(PatchBar, props({ onLibraryChange }));
    click(button(m.tree(), "Save as new version"));
    const first = onLibraryChange.mock.calls[0]![0] as LibraryEntry[];
    m.setProps(props({ onLibraryChange, userEntries: first }));
    click(button(m.tree(), "Save as new version"));
    const second = onLibraryChange.mock.calls[1]![0] as LibraryEntry[];
    const names = second.map((e) => e.patch.name);
    expect(new Set(names).size).toBe(names.length);
    expect(second).toHaveLength(3);
  });

  it("offers neither version control nor the browser when the callbacks are absent", () => {
    const m = mount(PatchBar, props({ onMutate: undefined }));
    expect(findAll(m.tree(), (t, p) => t === "button" && textOf(p.children) === "Mutate")).toHaveLength(0);
    expect(findAll(m.tree(), (t, p) => t === "button" && textOf(p.children) === "Patch browser")).toHaveLength(0);
  });
});

describe("opening and closing the Patch browser", () => {
  it("opens the browser, and closing stops the audition and returns focus to the button", () => {
    const onStopAudition = vi.fn();
    const m = mount(PatchBar, props({ onAudition: () => ({ ok: true }), onStopAudition }));
    const opener = button(m.tree(), "Patch browser");
    const focus = vi.fn();
    (opener.props["ref"] as { current: unknown }).current = { focus };
    expect(withProp(m.tree(), "onAudition")).toBeUndefined();
    click(opener);
    const browser = withProp(m.tree(), "onAudition")!;
    expect(browser.type).toBe(PatchBrowser);
    (browser.props["onClose"] as () => void)();
    expect(onStopAudition).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(withProp(m.tree(), "onAudition")).toBeUndefined();
  });
});
