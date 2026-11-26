// Section options on the Dance_Card (Requirement 21): the disclosure, the toggles, the fill Seed,
// announcements, and Sections without overrides.
import { DEFAULT_MIX } from "../../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../../src/app/audio/songEnds.js";
import { createElement } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { hashSeed } from "../../../src/app/audio/prng.js";
import { PROJECT_FORMAT, serializeProject } from "../../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../../src/app/audio/projectSchema.js";
import { emptyScene, SCENE_SLOTS } from "../../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../../src/app/audio/sceneModel.js";
import type { SynthPart } from "../../../src/app/audio/rollNotes.js";
import { moveSection } from "../../../src/app/audio/songTimeline.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import type { SongPlayerState } from "../../../src/app/engine/songPlayer.js";
import { DanceCard } from "../../../src/app/screens/SeanceTable/DanceCard.js";
import type { DanceCardProps } from "../../../src/app/screens/SeanceTable/DanceCard.js";
import { scanMarkup } from "../a11y/scan.js";
import { button, click, findAll, mount, textOf } from "./hookHarness.js";

const IDLE: SongPlayerState = { playing: false, sectionIndex: 0, barInSection: 0, loopSection: null, override: null };
const part = (patchId: string): SynthPart => ({
  patchId,
  volume: 80,
  mute: false,
  snapMode: "chromatic",
  bars: 1,
  notes: [],
});
const slots = (): SceneSlot[] => [
  { ...emptyScene("Intro"), parts: [part("p-organ"), part("p-bass")] },
  { ...emptyScene("Verse"), parts: [part("p-gone")] },
  ...Array.from({ length: SCENE_SLOTS - 2 }, () => null),
];
const NAMES: Record<string, string> = { "p-organ": "Parlour organ", "p-bass": "Upright bass" };
const patchName = (id: string): string | null => NAMES[id] ?? null;

const props = (over: Partial<DanceCardProps> = {}): DanceCardProps => ({
  song: [
    { sceneIndex: 0, bars: 4 },
    { sceneIndex: 1, bars: 8 },
  ],
  slots: slots(),
  selectedScene: 0,
  playerState: IDLE,
  onSongChange: () => {},
  onPlaySong: () => {},
  onPlayFrom: () => {},
  onStopSong: () => {},
  onLoopSection: () => {},
  announce: () => {},
  patchName,
  ...over,
});
const OPEN_1 = "Options for section 1, Intro";
const OPEN_2 = "Options for section 2, Verse";
const html = (el: ReactElement): string => renderToStaticMarkup(el);

describe("Section options", () => {
  it("is a named disclosure that opens and closes", () => {
    const m = mount(DanceCard, props());
    const toggle = () => button(m.tree(), OPEN_1);
    expect(toggle().props["aria-expanded"]).toBe(false);
    expect(findAll(m.tree(), (_t, p) => p["role"] === "group" && String(p["aria-label"]).startsWith("Section options"))).toHaveLength(0);
    click(toggle());
    expect(toggle().props["aria-expanded"]).toBe(true);
    const panel = findAll(m.tree(), (_t, p) => String(p["aria-label"]).startsWith("Section options"));
    expect(panel).toHaveLength(1);
    expect(panel[0]!.props["aria-label"]).toBe("Section options, section 1, A");
    click(toggle());
    expect(toggle().props["aria-expanded"]).toBe(false);
  });

  it("names Drums, each existing part with its patch, and Fill; each toggle reports pressed state", () => {
    const m = mount(DanceCard, props({ song: [{ sceneIndex: 0, bars: 4, overrides: { mutedParts: [1] } }] }));
    click(button(m.tree(), OPEN_1));
    expect(button(m.tree(), "Drums").props["aria-pressed"]).toBe(true);
    expect(button(m.tree(), "Mute part 1, Parlour organ").props["aria-pressed"]).toBe(false);
    expect(button(m.tree(), "Mute part 2, Upright bass").props["aria-pressed"]).toBe(true);
    expect(button(m.tree(), "Fill on last bar").props["aria-pressed"]).toBe(false);
  });

  it("reads 'no patch' for a part whose patch has no name", () => {
    const m = mount(DanceCard, props());
    click(button(m.tree(), OPEN_2));
    expect(button(m.tree(), "Mute part 1, no patch")).toBeDefined();
    const bare = mount(DanceCard, props({ patchName: undefined }));
    click(button(bare.tree(), OPEN_1));
    expect(button(bare.tree(), "Mute part 2, no patch")).toBeDefined();
  });

  it("disables Fill while drums are off, keeping its name and a visible description", () => {
    const off: Song = [{ sceneIndex: 0, bars: 4, overrides: { drumsOff: true, fill: 7 } }];
    const m = mount(DanceCard, props({ song: off }));
    click(button(m.tree(), OPEN_1));
    expect(button(m.tree(), "Drums").props["aria-pressed"]).toBe(false);
    const fill = button(m.tree(), "Fill on last bar");
    expect(fill.props["disabled"]).toBe(true);
    const hintId = fill.props["aria-describedby"] as string;
    expect(hintId).toBeTruthy();
    const hint = findAll(m.tree(), (_t, p) => p["id"] === hintId);
    expect(hint.map((e) => textOf(e)).join("")).toBe("Turn drums on to add a fill.");

    const on = mount(DanceCard, props());
    click(button(on.tree(), OPEN_1));
    expect(button(on.tree(), "Fill on last bar").props["disabled"]).toBeFalsy();
    expect(button(on.tree(), "Fill on last bar").props["aria-describedby"]).toBeUndefined();
    expect(html(on.tree())).not.toContain("Turn drums on to add a fill.");
  });

  it("stores the Seed from the position and Scene when the fill is turned on, and clears it when off", () => {
    const onSongChange = vi.fn();
    const m = mount(DanceCard, props({ onSongChange }));
    click(button(m.tree(), OPEN_2));
    click(button(m.tree(), "Fill on last bar"));
    const next = onSongChange.mock.calls[0]![0] as Song;
    expect(next[1]!.overrides).toEqual({ fill: hashSeed(1, 1) });
    expect(next[0]!.overrides).toBeUndefined();

    const again = mount(DanceCard, props({ song: next, onSongChange }));
    click(button(again.tree(), OPEN_2));
    expect(button(again.tree(), "Fill on last bar").props["aria-pressed"]).toBe(true);
    click(button(again.tree(), "Fill on last bar"));
    expect((onSongChange.mock.calls[1]![0] as Song)[1]!.overrides).toBeUndefined();
  });

  it("keeps the stored Seed after the Section moves", () => {
    const onSongChange = vi.fn();
    const m = mount(DanceCard, props({ onSongChange }));
    click(button(m.tree(), OPEN_2));
    click(button(m.tree(), "Fill on last bar"));
    const withFill = onSongChange.mock.calls[0]![0] as Song;
    const seed = hashSeed(1, 1);

    onSongChange.mockClear();
    const moving = mount(DanceCard, props({ song: withFill, onSongChange }));
    click(button(moving.tree(), "Move up section 2, B"));
    const moved = onSongChange.mock.calls[0]![0] as Song;
    expect(moved[0]!.sceneIndex).toBe(1);
    expect(moved[0]!.overrides?.fill).toBe(seed);
    expect(moveSection(withFill, 1, 0)[0]!.overrides?.fill).toBe(seed);
    // The options panel closes on a move.
    expect(findAll(moving.tree(), (_t, p) => String(p["aria-label"]).startsWith("Section options"))).toHaveLength(0);
  });

  it("announces each change with the Section number and Scene letter", () => {
    const announce = vi.fn();
    const song: Song = [
      { sceneIndex: 0, bars: 4 },
      { sceneIndex: 1, bars: 8 },
    ];
    const m = mount(DanceCard, props({ song, announce }));
    click(button(m.tree(), OPEN_2));
    click(button(m.tree(), "Drums"));
    expect(announce).toHaveBeenLastCalledWith("Section 2, B: drums off");
    click(button(m.tree(), "Mute part 1, no patch"));
    expect(announce).toHaveBeenLastCalledWith("Section 2, B: part 1 muted");
    click(button(m.tree(), "Fill on last bar"));
    expect(announce).toHaveBeenLastCalledWith("Section 2, B: fill on last bar on");

    const back = mount(
      DanceCard,
      props({
        announce,
        song: [{ sceneIndex: 0, bars: 4 }, { sceneIndex: 1, bars: 8, overrides: { drumsOff: true, mutedParts: [0], fill: 3 } }],
      }),
    );
    click(button(back.tree(), OPEN_2));
    click(button(back.tree(), "Drums"));
    expect(announce).toHaveBeenLastCalledWith("Section 2, B: drums on");
    click(button(back.tree(), "Mute part 1, no patch"));
    expect(announce).toHaveBeenLastCalledWith("Section 2, B: part 1 unmuted");

    const filled = mount(DanceCard, props({ announce, song: [{ sceneIndex: 0, bars: 4, overrides: { fill: 3 } }] }));
    click(button(filled.tree(), OPEN_1));
    click(button(filled.tree(), "Fill on last bar"));
    expect(announce).toHaveBeenLastCalledWith("Section 1, A: fill on last bar off");
  });

  it("renders a Section without overrides as before, and sends nothing until a toggle is used", () => {
    const onSongChange = vi.fn();
    const m = mount(DanceCard, props({ onSongChange }));
    expect(button(m.tree(), "Play from section 1, A")).toBeDefined();
    expect(button(m.tree(), "Loop section 2, B").props["aria-pressed"]).toBe(false);
    click(button(m.tree(), OPEN_1));
    click(button(m.tree(), OPEN_1));
    expect(onSongChange).not.toHaveBeenCalled();
    click(button(m.tree(), "Add section"));
    const added = onSongChange.mock.calls[0]![0] as Song;
    expect(added.every((s) => !("overrides" in s))).toBe(true);

    const project: ProjectFile = {
      format: PROJECT_FORMAT,
      schemaVersion: 5,
      banks: [{ id: "b1", name: "Bank A", pads: Array.from({ length: 16 }, () => null) }],
      recordId: "rec-1",
      tempo: 100,
      scenes: Array.from({ length: SCENE_SLOTS }, () => null),
      song: added,
      patches: [],
      guests: [],
      mix: DEFAULT_MIX,
      intro: DEFAULT_ENDS.intro,
      ending: DEFAULT_ENDS.ending,
    };
    expect(serializeProject(project)).not.toContain("overrides");
  });

  it("ignores a muted index with no part: no toggle for it, nothing thrown", () => {
    const song: Song = [{ sceneIndex: 0, bars: 4, overrides: { mutedParts: [3] } }];
    const m = mount(DanceCard, props({ song }));
    click(button(m.tree(), OPEN_1));
    const names = findAll(m.tree(), (t) => t === "button").map((b) => textOf(b));
    expect(names.filter((n) => n.startsWith("Mute part"))).toEqual([
      "Mute part 1, Parlour organ",
      "Mute part 2, Upright bass",
    ]);
    expect(button(m.tree(), "Mute part 1, Parlour organ").props["aria-pressed"]).toBe(false);
    expect(button(m.tree(), "Mute part 2, Upright bass").props["aria-pressed"]).toBe(false);
  });

  it("passes the accessibility scan with the options open, drums on and off", () => {
    for (const song of [
      [{ sceneIndex: 0, bars: 4 }],
      [{ sceneIndex: 0, bars: 4, overrides: { drumsOff: true, mutedParts: [0] } }],
      [{ sceneIndex: 0, bars: 4, overrides: { fill: 5, mutedParts: [1] } }],
    ] as Song[]) {
      const m = mount(DanceCard, props({ song }));
      click(button(m.tree(), OPEN_1));
      const out = html(m.tree());
      expect(out).toContain("Fill on last bar");
      expect(scanMarkup(out), JSON.stringify(song)).toEqual([]);
    }
  });
});
