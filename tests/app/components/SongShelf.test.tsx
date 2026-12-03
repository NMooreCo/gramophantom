// The Song_Shelf panel (song-shelf task 8.4): roles and names, the roving tab stop and keys, inline
// rename, delete and Undo focus, the full shelf, status text and long names.
// The node harness has no layout. Refs are given fakes, so "focus" means the fake's focus() was called.
// Requirements: 3.4, 3.9, 3.13, 11.3, 11.4, 11.5, 11.6, 11.12
import { readFileSync } from "node:fs";
import { createElement } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parseShelfText, serializeShelf, SHELF_CAP, SHELF_FORMAT, SHELF_SCHEMA_VERSION, SONG_NAME_MAX, STARTER_FORM } from "../../../src/app/audio/shelf";
import type { ShelfIndex, ShelfRow } from "../../../src/app/audio/shelf";
import { ActiveSongName, formLabel, SHELF_FULL_TEXT, SongShelf } from "../../../src/app/screens/SeanceTable/SongShelf";
import type { SongShelfProps } from "../../../src/app/screens/SeanceTable/SongShelf";
import type { ShelfOutcome } from "../../../src/app/screens/SeanceTable/useShelf";
import { scanMarkup } from "../a11y/scan";
import { renderHook } from "../renderHook";
import { button, click, findAll, textOf } from "./hookHarness";
import type { Props } from "./hookHarness";

const row = (n: number, over: Partial<ShelfRow> = {}): ShelfRow => ({
  id: `s${n}`,
  name: n === 1 ? "Song 1" : `Take ${n}`,
  take: n === 1 ? null : n,
  form: n === 1 ? null : "blues",
  bars: 12 * n,
  editedAt: Date.UTC(2026, 4, 12, 14, 5),
  ...over,
});

const ok = (id: string | null): ShelfOutcome => ({ ok: true, id });

function propsOf(over: Partial<SongShelfProps> = {}): SongShelfProps {
  return {
    rows: [row(1), row(2), row(3)],
    activeId: "s2",
    isFull: false,
    status: "",
    canUndo: false,
    undoName: null,
    onNew: vi.fn(() => ok("s4")),
    onTake: vi.fn(() => ok("s4")),
    onDuplicate: vi.fn(() => ok("s4")),
    onRename: vi.fn(() => ok("s2")),
    onDelete: vi.fn(() => ok("s3")),
    onUndo: vi.fn(() => ok("s2")),
    onSwitch: vi.fn((id: string) => ok(id)),
    ...over,
  };
}

interface Fake {
  focus: ReturnType<typeof vi.fn>;
  select: ReturnType<typeof vi.fn>;
}

/** Mounts the panel with effects. `attach` gives every row button a fake element, by position. */
function mountShelf(props: SongShelfProps) {
  const h = renderHook<ReactElement>(() => SongShelf(props) as ReactElement);
  const fakes: Fake[] = [];
  const picks = (): ReactElement<Props>[] => findAll(h.current, (_t, p) => typeof p.className === "string" && p.className === "sh-pick");
  const attach = (): void => {
    picks().forEach((el, i) => {
      fakes[i] ??= { focus: vi.fn(), select: vi.fn() };
      (el.props["ref"] as (e: unknown) => void)(fakes[i]);
    });
  };
  attach();
  return { h, fakes, picks, attach, tree: () => h.current };
}

const key = (k: string) => ({ key: k, preventDefault: vi.fn() });
const fire = (el: ReactElement<Props>, name: string, e: unknown): void => (el.props[name] as (e: unknown) => void)(e);
const inputOf = (tree: ReactElement) => findAll(tree, (t, p) => t === "input" && p["type"] === "text")[0];
const statusText = (tree: ReactElement): string => textOf(findAll(tree, (_t, p) => p.className === "sh-status-text")[0]);

describe("SongShelf: roles and names", () => {
  it("is a labelled section with a named list, one row per song and a count", () => {
    const out = renderToStaticMarkup(createElement(SongShelf, propsOf()));
    expect(out).toContain("<h3");
    expect(out).toContain("Songs on this record");
    expect(out).toContain("3 of 12 songs");
    expect(out).toMatch(/<section[^>]*aria-labelledby=/);
    expect(out).toMatch(/<ul[^>]*role="list"[^>]*aria-labelledby=/);
    expect((out.match(/class="sh-pick"/g) ?? []).length).toBe(3);
  });

  it("marks only the Active_Song with aria-current, and gives one tab stop", () => {
    const m = mountShelf(propsOf());
    const picks = m.picks();
    expect(picks.map((p) => p.props["aria-current"])).toEqual([undefined, "true", undefined]);
    expect(picks.map((p) => p.props["tabIndex"])).toEqual([-1, 0, -1]);
  });

  it("names each row with its song, form, bars and edited time, and the actions with the song's name", () => {
    const m = mountShelf(propsOf());
    expect(m.picks()[1]!.props["aria-label"]).toMatch(/^Take 2, 12-bar blues, 24 bars, edited /);
    expect(m.picks()[0]!.props["aria-label"]).toMatch(/^Song 1, No form set, 12 bars, edited /);
    for (const label of ["New song", "Write another take", "Duplicate", "Rename", "Delete"]) {
      expect(button(m.tree(), `${label}, Take 2`).props["disabled"]).toBe(false);
    }
    const group = findAll(m.tree(), (_t, p) => p["role"] === "group")[0]!;
    expect(group.props["aria-label"]).toBe("Actions for Take 2");
  });

  it("uses the singular for one bar", () => {
    const m = mountShelf(propsOf({ rows: [row(1, { bars: 1 })], activeId: "s1" }));
    expect(m.picks()[0]!.props["aria-label"]).toContain("1 bar,");
  });

  it("passes the accessibility scan in each state", () => {
    const states: SongShelfProps[] = [
      propsOf(),
      propsOf({ canUndo: true, undoName: "Take 3", status: "Take 3 removed" }),
      propsOf({ rows: Array.from({ length: SHELF_CAP }, (_, i) => row(i + 1)), isFull: true }),
      propsOf({ rows: [], activeId: null }),
    ];
    for (const p of states) expect(scanMarkup(renderToStaticMarkup(createElement(SongShelf, p)))).toEqual([]);
  });

  it("a Draft reads as one unsaved row, and only the adding actions work", () => {
    const m = mountShelf(propsOf({ rows: [], activeId: null }));
    expect(m.picks()).toHaveLength(1);
    expect(m.picks()[0]!.props["aria-label"]).toBe("Song 1, not saved yet");
    expect(button(m.tree(), "Duplicate, Song 1").props["disabled"]).toBe(true);
    expect(button(m.tree(), "Rename, Song 1").props["disabled"]).toBe(true);
    expect(button(m.tree(), "Delete, Song 1").props["disabled"]).toBe(true);
    expect(button(m.tree(), "New song, Song 1").props["disabled"]).toBe(false);
  });

  it("ActiveSongName shows the name as text", () => {
    const out = renderToStaticMarkup(createElement(ActiveSongName, { name: "Take 2" }));
    expect(out).toContain("Take 2");
  });
});

describe("SongShelf: keys", () => {
  it("Arrow keys, Home and End move focus between rows, stopping at the ends", () => {
    const m = mountShelf(propsOf());
    const e1 = key("ArrowDown");
    fire(m.picks()[1]!, "onKeyDown", e1);
    expect(e1.preventDefault).toHaveBeenCalled();
    expect(m.fakes[2]!.focus).toHaveBeenCalledTimes(1);

    fire(m.picks()[2]!, "onKeyDown", key("ArrowDown"));
    expect(m.fakes[2]!.focus).toHaveBeenCalledTimes(2); // clamped at the last row

    fire(m.picks()[2]!, "onKeyDown", key("Home"));
    expect(m.fakes[0]!.focus).toHaveBeenCalledTimes(1);
    fire(m.picks()[0]!, "onKeyDown", key("ArrowUp"));
    expect(m.fakes[0]!.focus).toHaveBeenCalledTimes(2); // clamped at the first row
    fire(m.picks()[0]!, "onKeyDown", key("End"));
    expect(m.fakes[2]!.focus).toHaveBeenCalledTimes(3);
  });

  it("the tab stop follows focus", () => {
    const m = mountShelf(propsOf());
    fire(m.picks()[0]!, "onFocus", {});
    expect(m.picks().map((p) => p.props["tabIndex"])).toEqual([0, -1, -1]);
  });

  it("Enter and Space are left to the button, which turns them into a click; the click switches", () => {
    const props = propsOf();
    const m = mountShelf(props);
    for (const k of ["Enter", " "]) {
      const e = key(k);
      fire(m.picks()[0]!, "onKeyDown", e);
      expect(e.preventDefault).not.toHaveBeenCalled();
    }
    expect(m.picks()[0]!.props["type"]).toBe("button");
    click(m.picks()[0]!);
    expect(props.onSwitch).toHaveBeenCalledWith("s1");
    expect(m.fakes[0]!.focus).toHaveBeenCalledTimes(1);
  });

  it("clicking the open song, or a refused switch, moves nothing", () => {
    const props = propsOf({ onSwitch: vi.fn(() => ({ ok: false, reason: "no" }) as ShelfOutcome) });
    const m = mountShelf(props);
    click(m.picks()[1]!);
    expect(props.onSwitch).not.toHaveBeenCalled();
    click(m.picks()[0]!);
    expect(props.onSwitch).toHaveBeenCalledTimes(1);
    expect(m.fakes[0]!.focus).not.toHaveBeenCalled();
  });
});

describe("SongShelf: rename", () => {
  const open = (props: SongShelfProps) => {
    const m = mountShelf(props);
    click(button(m.tree(), "Rename, Take 2"));
    return m;
  };

  it("opens a labelled field holding the current name", () => {
    const m = open(propsOf());
    const input = inputOf(m.tree())!;
    expect(input.props["value"]).toBe("Take 2");
    const label = findAll(m.tree(), (t) => t === "label")[0]!;
    expect(textOf(label)).toBe("New name for Take 2");
    expect(label.props["htmlFor"]).toBe(input.props["id"]);
    expect(button(m.tree(), "Rename, Take 2").props["disabled"]).toBe(true);
  });

  it("Enter (the form submit) sends the typed name, closes the field and returns focus to the row", () => {
    const props = propsOf();
    const m = open(props);
    fire(inputOf(m.tree())!, "onChange", { target: { value: "Late blues" } });
    const prevent = vi.fn();
    fire(findAll(m.tree(), (t) => t === "form")[0]!, "onSubmit", { preventDefault: prevent });
    expect(prevent).toHaveBeenCalled();
    expect(props.onRename).toHaveBeenCalledWith("Late blues");
    expect(inputOf(m.tree())).toBeUndefined();
    expect(m.fakes[1]!.focus).toHaveBeenCalledTimes(1);
  });

  it("a refusal keeps the field open with the typed text, and sends nothing else", () => {
    const props = propsOf({ onRename: vi.fn(() => ({ ok: false, reason: "A song needs a name." }) as ShelfOutcome) });
    const m = open(props);
    fire(inputOf(m.tree())!, "onChange", { target: { value: "   " } });
    fire(findAll(m.tree(), (t) => t === "form")[0]!, "onSubmit", { preventDefault: vi.fn() });
    expect(props.onRename).toHaveBeenCalledWith("   ");
    expect(inputOf(m.tree())!.props["value"]).toBe("   ");
    expect(m.fakes[1]!.focus).not.toHaveBeenCalled();
  });

  it("Escape and Cancel close the field without renaming, and focus returns to the row", () => {
    const props = propsOf();
    const m = open(props);
    const e = key("Escape");
    fire(inputOf(m.tree())!, "onKeyDown", e);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(inputOf(m.tree())).toBeUndefined();
    expect(m.fakes[1]!.focus).toHaveBeenCalledTimes(1);

    click(button(m.tree(), "Rename, Take 2"));
    click(button(m.tree(), "Cancel"));
    expect(inputOf(m.tree())).toBeUndefined();
    expect(props.onRename).not.toHaveBeenCalled();
  });

  it("other keys in the field are left alone", () => {
    const m = open(propsOf());
    const e = key("a");
    fire(inputOf(m.tree())!, "onKeyDown", e);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(inputOf(m.tree())).toBeDefined();
  });
});

describe("SongShelf: delete, Undo and adding", () => {
  it("Delete puts focus on the row the shelf lands on", () => {
    const props = propsOf();
    const m = mountShelf(props);
    click(button(m.tree(), "Delete, Take 2"));
    expect(props.onDelete).toHaveBeenCalledTimes(1);
    expect(m.fakes[2]!.focus).toHaveBeenCalledTimes(1);
  });

  it("a refused Delete moves no focus", () => {
    const props = propsOf({ onDelete: vi.fn(() => ({ ok: false, reason: "x" }) as ShelfOutcome) });
    const m = mountShelf(props);
    click(button(m.tree(), "Delete, Take 2"));
    expect(m.fakes.every((f) => f.focus.mock.calls.length === 0)).toBe(true);
  });

  it("Undo appears only when there is something to bring back, names it, and focuses the restored row", () => {
    expect(findAll(mountShelf(propsOf()).tree(), (t, p) => t === "button" && textOf(p.children) === "Undo")).toHaveLength(0);
    const props = propsOf({ canUndo: true, undoName: "Take 3", onUndo: vi.fn(() => ok("s1")) });
    const m = mountShelf(props);
    const undo = button(m.tree(), "Undo, bring back Take 3");
    click(undo);
    expect(props.onUndo).toHaveBeenCalledTimes(1);
    expect(m.fakes[0]!.focus).toHaveBeenCalledTimes(1);
  });

  it("New song, Write another take and Duplicate call their handlers and focus the new row", () => {
    const props = propsOf({ onNew: vi.fn(() => ok("s3")) });
    const m = mountShelf(props);
    click(button(m.tree(), "New song, Take 2"));
    click(button(m.tree(), "Write another take, Take 2"));
    click(button(m.tree(), "Duplicate, Take 2"));
    expect(props.onNew).toHaveBeenCalledTimes(1);
    expect(props.onTake).toHaveBeenCalledTimes(1);
    expect(props.onDuplicate).toHaveBeenCalledTimes(1);
    expect(m.fakes[2]!.focus).toHaveBeenCalledTimes(1);
  });
});

describe("SongShelf: the full shelf and the status line", () => {
  const fullRows = Array.from({ length: SHELF_CAP }, (_, i) => row(i + 1));

  it("disables the three adding actions, points them at the full text and says so", () => {
    const m = mountShelf(propsOf({ rows: fullRows, activeId: "s5", isFull: true }));
    const ids = new Set<unknown>();
    for (const label of ["New song", "Write another take", "Duplicate"]) {
      const b = button(m.tree(), `${label}, Take 5`);
      expect(b.props["disabled"]).toBe(true);
      ids.add(b.props["aria-describedby"]);
    }
    expect(ids.size).toBe(1);
    const target = findAll(m.tree(), (_t, p) => p["id"] === [...ids][0])[0]!;
    expect(textOf(target)).toBe(SHELF_FULL_TEXT);
    expect(statusText(m.tree())).toBe(SHELF_FULL_TEXT);
    // Rename and Delete stay available, so the shelf can make room.
    expect(button(m.tree(), "Delete, Take 5").props["disabled"]).toBe(false);
    expect(button(m.tree(), "Rename, Take 5").props["disabled"]).toBe(false);
    expect(textOf(m.tree())).toContain("12 of 12 songs");
  });

  it("a status message replaces the full text, and the not-full panel carries no describedby", () => {
    const full = mountShelf(propsOf({ rows: fullRows, activeId: "s5", isFull: true, status: "Take 5 removed" }));
    expect(statusText(full.tree())).toBe("Take 5 removed");
    const open = mountShelf(propsOf({ status: "Take 3 is open" }));
    expect(statusText(open.tree())).toBe("Take 3 is open");
    expect(button(open.tree(), "New song, Take 2").props["aria-describedby"]).toBeUndefined();
    expect(statusText(mountShelf(propsOf()).tree())).toBe("");
  });
});

describe("SongShelf: long names", () => {
  it("keeps the whole name in the accessible name and the text, and leaves the cutting to CSS", () => {
    const long = "W".repeat(SONG_NAME_MAX);
    const m = mountShelf(propsOf({ rows: [row(1, { name: long })], activeId: "s1" }));
    expect(m.picks()[0]!.props["aria-label"]).toContain(long);
    const name = findAll(m.tree(), (_t, p) => p.className === "sh-name")[0]!;
    expect(textOf(name)).toBe(long);
    expect(button(m.tree(), `Rename, ${long}`)).toBeDefined();
  });
});

describe("SongShelf: list sized to its songs (task 14.4)", () => {
  const rowsVar = (rows: ShelfRow[]): string | undefined =>
    /class="sh-list"[^>]*style="--sh-rows:(\d+)/.exec(
      renderToStaticMarkup(createElement(SongShelf, propsOf({ rows, activeId: rows[0]!.id }))),
    )?.[1];

  it("sets the row count from the first render, capped at six", () => {
    expect(rowsVar([row(1), row(2), row(3)])).toBe("3");
    expect(rowsVar(Array.from({ length: 9 }, (_, i) => row(i + 1)))).toBe("6");
  });

  it("the stylesheet sizes the list by that count, not by a fixed six rows", () => {
    const css = readFileSync("src/app/screens/SeanceTable/songshelf.css", "utf8");
    expect(css).toMatch(/\.sh-list\s*{[^}]*height:\s*max\(0px, calc\(var\(--sh-rows/);
  });
});

// song-timing R2.12: a starter is labelled "Starter" with its real bars; rows from a form, or saved before the fix,
// keep their labels (R3.10, R3.11).
describe("SongShelf: the starter label (song-timing 4)", () => {
  it("reads 'Starter · 32 bars' for a starter row, in the text and the row's name", () => {
    const m = mountShelf(propsOf({ rows: [row(1), row(2, { form: "starter", bars: 32 })] }));
    expect(m.picks()[1]!.props["aria-label"]).toMatch(/^Take 2, Starter, 32 bars, edited /);
    const out = renderToStaticMarkup(createElement(SongShelf, propsOf({ rows: [row(2, { form: "starter", bars: 32 })], activeId: "s2" })));
    expect(out).toContain("Starter \u00b7 32 bars");
    expect(out).not.toContain("12-bar blues");
  });

  it("keeps the labels of every other form", () => {
    expect([formLabel("blues"), formLabel("aaba"), formLabel("verse-chorus"), formLabel(null), formLabel("starter")]).toEqual([
      "12-bar blues",
      "AABA",
      "Verse and chorus",
      "No form set",
      "Starter",
    ]);
  });

  it("shelves every starter Take as 'starter', on any crate", () => {
    expect(STARTER_FORM).toBe("starter");
    const src = readFileSync("src/app/screens/SeanceTable/SeanceTable.tsx", "utf8");
    const line = src.split("\n").find((l) => l.includes("const formOfTake"));
    expect(line).toMatch(/=> STARTER_FORM;\s*$/);
    expect(line).not.toContain("recordStyle");
  });

  it("parses a saved shelf with a starter row, and one saved before the fix with each old form", () => {
    for (const form of ["starter", "blues", "aaba", "verse-chorus", null] as const) {
      const idx: ShelfIndex = { format: SHELF_FORMAT, schemaVersion: SHELF_SCHEMA_VERSION, recordId: "rec", active: "s1", nextTake: 2, nextSeq: 2, songs: [row(1, { form })] };
      const parsed = parseShelfText(serializeShelf(idx), "rec");
      expect(parsed.ok).toBe(true);
      if (parsed.ok) expect(parsed.shelf.songs[0]!.form).toBe(form);
    }
  });
});
