import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { emptyScene, SCENE_SLOTS } from "../../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../../src/app/audio/sceneModel.js";
import { MAX_SECTIONS, MAX_TOTAL_BARS } from "../../../src/app/audio/songTimeline.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import { DanceCard } from "../../../src/app/screens/SeanceTable/DanceCard.js";
import type { DanceCardProps } from "../../../src/app/screens/SeanceTable/DanceCard.js";
import type { SongPlayerState } from "../../../src/app/engine/songPlayer.js";
import { scanMarkup } from "../a11y/scan.js";
import { button, click, findAll, mount, textOf } from "./hookHarness.js";

const IDLE: SongPlayerState = { playing: false, sectionIndex: 0, barInSection: 0, loopSection: null, override: null };
const used = (name: string): SceneSlot => ({
  ...emptyScene(name),
  lanes: { voice: { mute: true, solo: false, locked: false } },
});
const slots = (): SceneSlot[] => [
  used("Intro"),
  used("Verse"),
  used("<b>x</b>"),
  ...Array.from({ length: SCENE_SLOTS - 3 }, () => null),
];

const baseProps = (over: Partial<DanceCardProps> = {}): DanceCardProps => ({
  song: [
    { sceneIndex: 0, bars: 4 },
    { sceneIndex: 1, bars: 8 },
    { sceneIndex: 2, bars: 2 },
  ],
  slots: slots(),
  selectedScene: 1,
  playerState: IDLE,
  onSongChange: () => {},
  onPlaySong: () => {},
  onPlayFrom: () => {},
  onStopSong: () => {},
  onLoopSection: () => {},
  announce: () => {},
  ...over,
});
const html = (over: Partial<DanceCardProps> = {}): string =>
  renderToStaticMarkup(createElement(DanceCard, baseProps(over)));
const alertText = (tree: unknown): string =>
  findAll(tree as never, (_t, p) => p["role"] === "alert")
    .map((e) => textOf(e))
    .join("");
const rows = (tree: unknown) => findAll(tree as never, (t) => t === "li");
const inputs = (tree: unknown) => findAll(tree as never, (t) => t === "input");
const type = (el: { props: Record<string, unknown> }, value: string): void =>
  (el.props["onChange"] as (e: unknown) => void)({ target: { value } });
const fire = (el: { props: Record<string, unknown> }, name: string, e: unknown): void =>
  (el.props[name] as (e: unknown) => void)(e);
const fakeDt = () => {
  const data: Record<string, string> = {};
  return {
    dt: {
      effectAllowed: "",
      dropEffect: "",
      setData: (k: string, v: string) => {
        data[k] = v;
      },
    },
    data,
  };
};
const bars = (song: Song): number[] => song.map((s) => s.bars);

describe("DanceCard", () => {
  it("adds the selected scene and announces it", () => {
    const onSongChange = vi.fn();
    const announce = vi.fn();
    const m = mount(DanceCard, baseProps({ onSongChange, announce }));
    click(button(m.tree(), "Add section"));
    const next = onSongChange.mock.calls[0]![0] as Song;
    expect(next).toHaveLength(4);
    expect(next[3]!.sceneIndex).toBe(1);
    expect(announce).toHaveBeenCalledExactlyOnceWith("Added B. 4 sections.");
  });

  it("removes a section and announces it", () => {
    const onSongChange = vi.fn();
    const announce = vi.fn();
    const m = mount(DanceCard, baseProps({ onSongChange, announce }));
    click(button(m.tree(), "Remove section 2, B"));
    expect((onSongChange.mock.calls[0]![0] as Song).map((s) => s.sceneIndex)).toEqual([0, 2]);
    expect(announce).toHaveBeenCalledExactlyOnceWith("Removed B. 2 sections.");
  });

  it("moves a section with the buttons and announces the new position", () => {
    const onSongChange = vi.fn();
    const announce = vi.fn();
    const m = mount(DanceCard, baseProps({ onSongChange, announce }));
    click(button(m.tree(), "Move down section 1, A"));
    expect((onSongChange.mock.calls[0]![0] as Song).map((s) => s.sceneIndex)).toEqual([1, 0, 2]);
    expect(announce).toHaveBeenLastCalledWith("Moved A to position 2 of 3");
    click(button(m.tree(), "Move up section 3, C"));
    expect((onSongChange.mock.calls[1]![0] as Song).map((s) => s.sceneIndex)).toEqual([0, 2, 1]);
    expect(announce).toHaveBeenLastCalledWith("Moved C to position 2 of 3");
  });

  it("shows the reason when the song has too many sections, and changes nothing", () => {
    const onSongChange = vi.fn();
    const full: Song = Array.from({ length: MAX_SECTIONS }, () => ({ sceneIndex: 0, bars: 1 }));
    const m = mount(DanceCard, baseProps({ song: full, onSongChange }));
    click(button(m.tree(), "Add section"));
    expect(onSongChange).not.toHaveBeenCalled();
    expect(alertText(m.tree())).toContain(`at most ${MAX_SECTIONS} sections`);
  });

  it("shows the reason when the song would pass the bar limit", () => {
    const onSongChange = vi.fn();
    const long: Song = [{ sceneIndex: 0, bars: 64 }, { sceneIndex: 0, bars: 64 }, { sceneIndex: 0, bars: 64 }, { sceneIndex: 0, bars: 64 }];
    expect(long.reduce((a, s) => a + s.bars, 0)).toBe(MAX_TOTAL_BARS);
    const m = mount(DanceCard, baseProps({ song: long, onSongChange }));
    click(button(m.tree(), "Add section"));
    expect(onSongChange).not.toHaveBeenCalled();
    expect(alertText(m.tree())).toContain(`at most ${MAX_TOTAL_BARS} bars in all`);
  });

  it("keeps the old length and shows the reason for a bad length", () => {
    for (const bad of ["0", "65", "abc", "2.5", ""]) {
      const onSongChange = vi.fn();
      const m = mount(DanceCard, baseProps({ onSongChange }));
      type(inputs(m.tree())[0]!, bad);
      expect((inputs(m.tree())[0]!.props["value"] as string)).toBe(bad);
      fire(inputs(m.tree())[0]!, "onBlur", {});
      expect(onSongChange).not.toHaveBeenCalled();
      expect(alertText(m.tree())).toContain("1 to 64 whole bars. The old length stays.");
      expect(inputs(m.tree())[0]!.props["value"]).toBe("4");
    }
  });

  it("commits a good length on Enter and drops the draft on Escape", () => {
    const onSongChange = vi.fn();
    const m = mount(DanceCard, baseProps({ onSongChange }));
    type(inputs(m.tree())[1]!, " 16 ");
    fire(inputs(m.tree())[1]!, "onKeyDown", { key: "Enter" });
    expect(bars(onSongChange.mock.calls[0]![0] as Song)).toEqual([4, 16, 2]);
    expect(alertText(m.tree())).toBe("");
    type(inputs(m.tree())[1]!, "3");
    fire(inputs(m.tree())[1]!, "onKeyDown", { key: "Escape" });
    expect(inputs(m.tree())[1]!.props["value"]).toBe("8");
    expect(onSongChange).toHaveBeenCalledTimes(1);
  });

  it("disables Move up on the first row and Move down on the last", () => {
    const m = mount(DanceCard, baseProps());
    expect(button(m.tree(), "Move up section 1, A").props["disabled"]).toBe(true);
    expect(button(m.tree(), "Move down section 1, A").props["disabled"]).toBe(false);
    expect(button(m.tree(), "Move up section 3, C").props["disabled"]).toBe(false);
    expect(button(m.tree(), "Move down section 3, C").props["disabled"]).toBe(true);
  });

  it("is operable without a pointer: every action is a real button or text field", () => {
    const onPlayFrom = vi.fn();
    const onLoopSection = vi.fn();
    const onPlaySong = vi.fn();
    const m = mount(DanceCard, baseProps({ onPlayFrom, onLoopSection, onPlaySong }));
    click(button(m.tree(), "Play from section 2, B"));
    click(button(m.tree(), "Loop section 3, C"));
    click(button(m.tree(), "Play song"));
    expect(onPlayFrom).toHaveBeenCalledWith(1);
    expect(onLoopSection).toHaveBeenCalledWith(2);
    expect(onPlaySong).toHaveBeenCalledTimes(1);
    // Rows reorder by drag, but the same moves exist as buttons with labels.
    const out = html();
    expect(out.match(/Move up section/g)).toHaveLength(3);
    expect(out.match(/Move down section/g)).toHaveLength(3);
    expect(out).not.toContain('tabindex="-1"');
    expect(out).not.toContain('role="button"');
  });

  it("reorders by drag through the row handlers", () => {
    const onSongChange = vi.fn();
    const announce = vi.fn();
    const m = mount(DanceCard, baseProps({ onSongChange, announce }));
    const { dt, data } = fakeDt();
    fire(rows(m.tree())[0]!, "onDragStart", { dataTransfer: dt });
    expect(dt.effectAllowed).toBe("move");
    expect(data["text/plain"]).toBe("0");
    const prevent = vi.fn();
    fire(rows(m.tree())[2]!, "onDragOver", { preventDefault: prevent, dataTransfer: dt });
    expect(prevent).toHaveBeenCalled();
    expect(dt.dropEffect).toBe("move");
    expect(rows(m.tree())[2]!.props["data-dragover"]).toBe(true);
    fire(rows(m.tree())[2]!, "onDrop", { preventDefault: () => {}, dataTransfer: dt });
    expect((onSongChange.mock.calls[0]![0] as Song).map((s) => s.sceneIndex)).toEqual([1, 2, 0]);
    expect(announce).toHaveBeenCalledWith("Moved A to position 3 of 3");
    expect(rows(m.tree())[2]!.props["data-dragover"]).toBe(false);
  });

  it("ignores a drop that did not start on a row, and a drop on the same row", () => {
    const onSongChange = vi.fn();
    const m = mount(DanceCard, baseProps({ onSongChange }));
    const { dt } = fakeDt();
    const prevent = vi.fn();
    fire(rows(m.tree())[1]!, "onDragOver", { preventDefault: prevent, dataTransfer: dt });
    expect(prevent).not.toHaveBeenCalled();
    fire(rows(m.tree())[1]!, "onDrop", { preventDefault: () => {}, dataTransfer: dt });
    fire(rows(m.tree())[1]!, "onDragStart", { dataTransfer: dt });
    fire(rows(m.tree())[1]!, "onDrop", { preventDefault: () => {}, dataTransfer: dt });
    expect(onSongChange).not.toHaveBeenCalled();
    fire(rows(m.tree())[1]!, "onDragStart", { dataTransfer: dt });
    fire(rows(m.tree())[1]!, "onDragEnd", {});
    fire(rows(m.tree())[0]!, "onDrop", { preventDefault: () => {}, dataTransfer: dt });
    expect(onSongChange).not.toHaveBeenCalled();
  });

  it("shows a Scene name such as <b>x</b> as text", () => {
    const out = html();
    expect(out).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(out).not.toContain("<b>x</b>");
  });

  it("sets aria-current on the playing section only", () => {
    const playing: SongPlayerState = { ...IDLE, playing: true, sectionIndex: 1, barInSection: 4 };
    const m = mount(DanceCard, baseProps({ playerState: playing }));
    expect(rows(m.tree()).map((r) => r.props["aria-current"])).toEqual([undefined, "true", undefined]);
    const out = html({ playerState: playing });
    expect(out.match(/aria-current="true"/g)).toHaveLength(1);
    expect(out).toContain("width:50%");
    expect(html()).not.toContain("aria-current");
  });

  it("passes the accessibility scan, empty, idle and playing", () => {
    expect(scanMarkup(html())).toEqual([]);
    expect(scanMarkup(html({ song: [] }))).toEqual([]);
    expect(
      scanMarkup(html({ playerState: { ...IDLE, playing: true, sectionIndex: 2, barInSection: 1, loopSection: 2 } })),
    ).toEqual([]);
  });
});
