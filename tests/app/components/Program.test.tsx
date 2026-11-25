// the-program R11 to R13: the Mode_Bar and the Program grid, with the project's scanner.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { emptyBank } from "../../../src/app/audio/padBank.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { Scene } from "../../../src/app/audio/sceneModel.js";
import { tracksOf } from "../../../src/app/audio/trackPlan.js";
import type { ProgramContext } from "../../../src/app/audio/trackPlan.js";
import { IDLE_SONG_STATE } from "../../../src/app/engine/songPlayer.js";
import { ModeBar } from "../../../src/app/screens/SeanceTable/ModeBar.js";
import { PROGRAM_EMPTY, Program } from "../../../src/app/screens/SeanceTable/Program.js";
import type { ProgramProps } from "../../../src/app/screens/SeanceTable/Program.js";
import { SectionEditor } from "../../../src/app/screens/SeanceTable/SectionEditor.js";
import { scanMarkup } from "../a11y/scan.js";
import { findAll, mount } from "./hookHarness.js";

const verse: Scene = {
  ...emptyScene("Verse"),
  lanes: { voice: { mute: false, solo: false, locked: false }, band: { mute: true, solo: false, locked: false } },
  pattern: emptyScene("x").pattern.map((row, i) => row.map((_, s) => i === 0 && s % 4 === 0)),
};
const ctx: ProgramContext = {
  scenes: [verse, null, null, null, null, null, null, null],
  banks: [emptyBank("b1", "Voice phrases")],
  lanes: [
    { kind: "voice", label: "voice", greyed: false },
    { kind: "band", label: "band", greyed: false },
    { kind: "instrument-tuba", label: "tuba", greyed: true },
  ],
  hasOriginal: true,
};
const song = [
  { sceneIndex: 0, bars: 4 },
  { sceneIndex: 1, bars: 8 },
];
function props(over: Partial<ProgramProps> = {}): ProgramProps {
  return {
    song,
    ctx,
    tracks: tracksOf(ctx),
    glowOf: () => "glow-voice",
    selected: 0,
    onSelect: vi.fn(),
    onSongChange: vi.fn(),
    announce: vi.fn(),
    playerState: IDLE_SONG_STATE,
    beatPosition: () => 0,
    onSummonStarter: vi.fn(),
    onAddSection: vi.fn(),
    ...over,
  };
}
const render = (p: ProgramProps) => renderToStaticMarkup(createElement(Program, p));

describe("ModeBar", () => {
  it("is a tablist named Mode with Listen, Play and Arrange, the selected one reported", () => {
    const html = renderToStaticMarkup(createElement(ModeBar, { mode: "play", onMode: () => undefined }));
    expect(html).toContain('role="tablist" aria-label="Mode"');
    for (const t of ["Listen", "Play", "Arrange"]) expect(html).toContain(`>${t}</button>`);
    expect(html).toContain('aria-selected="true" tabindex="0">Play');
    expect(scanMarkup(html)).toEqual([]);
  });
  it("arrow keys move to the next mode", () => {
    const onMode = vi.fn();
    const m = mount(ModeBar, { mode: "play", onMode });
    const tabs = findAll(m.tree(), (t, q) => q["role"] === "tab");
    (tabs[1]?.props["onKeyDown"] as (e: unknown) => void)({ key: "ArrowRight", preventDefault: () => undefined });
    expect(onMode).toHaveBeenCalledWith("arrange");
  });
});

describe("Program", () => {
  it("shows a column per Section, a row per Track, and the hatched row for a greyed spirit", () => {
    const html = render(props());
    expect(html.match(/class="pg-colhead"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Section 1: Verse, 4 bars, Scene A"');
    expect(html).toContain("empty scene");
    expect(html).toContain("didn&#x27;t come through cleanly".replace("&#x27;", "’"));
    // voice, band, original, drums, bank: 5 rows of 2 cells (the tuba row has none).
    expect(html.match(/class="pg-cell"/g)).toHaveLength(10);
    expect(html).toContain('aria-label="voice, section 1, Scene A"');
    expect(html).toContain('aria-label="band, section 1, Scene A, silent in this scene"');
    expect(html).toContain("Summon a starter");
    expect(html).toContain("Add section");
    expect(scanMarkup(html)).toEqual([]);
  });
  it("shows the empty state with no Section", () => {
    const html = render(props({ song: [] }));
    expect(html).toContain(PROGRAM_EMPTY);
    expect(scanMarkup(html)).toEqual([]);
  });
  it("Space on a cell mutes the Track in that Section and announces it; arrows move without toggling", () => {
    const p = props();
    const m = mount(Program, p);
    const cells = findAll(m.tree(), (t, q) => q["className"] === "pg-cell");
    const key = (k: string) => (cells[0]?.props["onKeyDown"] as (e: unknown) => void)({ key: k, preventDefault: () => undefined });
    key("ArrowRight");
    expect(p.onSongChange).not.toHaveBeenCalled();
    key(" ");
    expect(p.onSongChange).toHaveBeenCalledWith([{ sceneIndex: 0, bars: 4, overrides: { trackMutes: ["lane:voice"] } }, song[1]]);
    expect(p.announce).toHaveBeenCalledWith("voice, section 1, Scene A: off");
  });
  it("the Section_Editor names every control with the Section", () => {
    const html = renderToStaticMarkup(
      createElement(SectionEditor, {
        song,
        index: 0,
        slots: ctx.scenes,
        banks: ctx.banks,
        loopSection: null,
        onSongChange: () => undefined,
        onSelect: () => undefined,
        onPlayFrom: () => undefined,
        onLoopSection: () => undefined,
        announce: () => undefined,
      }),
    );
    for (const c of ["Play from here", "Loop section", "Move up", "Move down", "Remove"]) expect(html).toContain(`${c}, section 1, Scene A`);
    expect(html).toContain("Bars in section 1");
    expect(scanMarkup(html)).toEqual([]);
  });
});
