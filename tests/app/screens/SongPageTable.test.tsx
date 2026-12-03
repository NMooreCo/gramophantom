// Song_Page table smoke test (song-sharing 8.4): it renders Play and Stop and the lanes, shows no editing
// control, imports no editing component and creates no AudioContext before a Play gesture.
// Static markup runs no effects, so nothing here builds the engine; the parity test is task 8.8.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyScene } from "../../../src/app/audio/sceneModel";
import type { SceneSlot } from "../../../src/app/audio/sceneModel";
import type { ProjectFile } from "../../../src/app/audio/projectSchema";
import type { SongPlayerState } from "../../../src/app/engine/songPlayer";
import fc from "fast-check";
import { clampTempo, initialProject } from "../../../src/app/lib/projectState";
import { SongPageTable } from "../../../src/app/screens/SongPage/SongPageTable";
import { renderHook } from "../renderHook";

// better-songs 17.2. Most tests here are static markup. The last block runs the component through renderHook over a
// fake table (with buffers) and a fake song player, so the strip and the marks are checked with the buffers known and
// while the song plays. The mocks pass through to the real modules unless a test sets `h.table` or `h.player`.
const h = vi.hoisted(() => ({ table: undefined as unknown, player: undefined as unknown, input: undefined as unknown }));
vi.mock("../../../src/app/components/Announcer", () => ({ say: vi.fn() }));
vi.mock("../../../src/app/screens/SeanceTable/useTable", async (importActual) => {
  const actual = await importActual<typeof import("../../../src/app/screens/SeanceTable/useTable")>();
  return {
    ...actual,
    useTable: (i: Parameters<typeof actual.useTable>[0]) => {
      h.input = i;
      return h.table ?? actual.useTable(i);
    },
  };
});
vi.mock("../../../src/app/screens/SeanceTable/useGuests", async (importActual) => {
  const actual = await importActual<typeof import("../../../src/app/screens/SeanceTable/useGuests")>();
  return { ...actual, useGuests: (i: Parameters<typeof actual.useGuests>[0]) => (h.table ? { ensureFor: () => undefined, version: 0 } : actual.useGuests(i)) };
});
vi.mock("../../../src/app/screens/SeanceTable/Lanes", async (importActual) => {
  const actual = await importActual<typeof import("../../../src/app/screens/SeanceTable/Lanes")>();
  const { createElement: el } = await import("react");
  return {
    ...actual,
    Lanes: (p: Parameters<typeof actual.Lanes>[0]) =>
      h.table
        ? el("div", null, p.lanes.map((l) => el("div", { key: l.kind, "data-lane": l.kind }, p.surfaceFor?.(l))))
        : el(actual.Lanes, p),
  };
});
vi.mock("../../../src/app/engine/songPlayer", async (importActual) => {
  const actual = await importActual<typeof import("../../../src/app/engine/songPlayer")>();
  return { ...actual, createSongPlayer: (o: Parameters<typeof actual.createSongPlayer>[0]) => h.player ?? actual.createSongPlayer(o) };
});

const stems = ["voice", "band"].map((kind) => ({ kind, format: "mp3", bytes: 1, url: `/audio/r1/${kind}` }));
const record = { id: "r1", stems, withheld: [{ kind: "instrument-piano" }] };
const project = initialProject("r1", 100);

describe("SongPageTable", () => {
  const real = (globalThis as { AudioContext?: unknown }).AudioContext;
  let ctor: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    ctor = vi.fn();
    (globalThis as { AudioContext?: unknown }).AudioContext = ctor;
  });
  afterEach(() => {
    (globalThis as { AudioContext?: unknown }).AudioContext = real;
  });

  const html = (): string =>
    renderToStaticMarkup(createElement(SongPageTable, { project, record }, createElement("p", { id: "kid" }, "child")));

  it("renders Play, Stop, the lanes and its children", () => {
    const h = html();
    expect(h).toMatch(/class="spt-btn spt-play"[^>]*>Play</);
    expect(h).toMatch(/class="spt-btn spt-stop"[^>]*>Stop</);
    expect(h).toContain('data-lane="voice"');
    expect(h).toContain('data-lane="instrument-piano"');
    expect(h).toContain('id="kid"');
  });

  it("keeps the Play label and a pressed state, with no class shared with the synth panel", () => {
    const h = html();
    expect(h).toMatch(/class="spt-btn spt-play" aria-pressed="false"[^>]*>Play</);
    expect(h).not.toMatch(/class="sp-btn/);
  });
  it("has no rule that hides the Play label in any state", () => {
    const css = readFileSync("src/app/screens/SongPage/songpage.css", "utf8");
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! }));
    const colour = (b: string): string | undefined => /(?:^|;|\s)color:\s*([^;]+);/.exec(b)?.[1]?.trim();
    const bg = (b: string): string | undefined => /background:\s*([^;]+);/.exec(b)?.[1]?.trim();
    const play = rules.filter((r) => r.sel.includes(".spt-play"));
    expect(play.length).toBeGreaterThan(0);
    for (const r of play) {
      expect(colour(r.body)).not.toBe("transparent");
      if (colour(r.body) !== undefined && bg(r.body) !== undefined) expect(colour(r.body)).not.toBe(bg(r.body));
      expect(r.body).not.toMatch(/(?:^|;|\s)(?:opacity:\s*0\s*;|visibility:\s*hidden|font-size:\s*0)/);
    }
    // Hover on the brass Play keeps its dark lettering, so no shared hover rule can match text to ground.
    const hover = play.find((r) => r.sel.includes(":hover"));
    expect(colour(hover?.body ?? "")).toBe("var(--amber-ink)");
    expect(css).not.toMatch(/\.sp-btn/);
  });
  it("shows no editing control", () => {
    const h = html();
    for (const marker of ["st-tempo-input", "st-loop", "st-volume", "ss-tab", "sg-cell", "pad-key", "pb-btn", "Share this song", "Lock "]) {
      expect(h).not.toContain(marker);
    }
    expect(h).not.toContain("draggable");
  });

  it("creates no AudioContext before a Play gesture", () => {
    html();
    expect(ctor).not.toHaveBeenCalled();
  });

  it("imports no editing component and no storage hook", () => {
    const src = readFileSync("src/app/screens/SongPage/SongPageTable.tsx", "utf8");
    const imports = src.split("\n").filter((l) => l.startsWith("import "));
    const banned = [
      "SongShelf", "Program", "Pads", "SynthPanel", "PadBankPanel", "MixPanel", "BounceDialog",
      "GuestPicker", "ChopPanel", "KeyboardPlay", "MidiConnect", "useProject", "useShelf", "TransportBar", "store",
    ];
    for (const name of banned) expect(imports.filter((l) => l.includes(`/${name}`) || l.includes(`{ ${name} }`))).toEqual([]);
  });
});

describe("SongPageTable controls (better-songs 13.5)", () => {
  const css = readFileSync("src/app/screens/SongPage/songpage.css", "utf8");
  const block = (sel: string): string =>
    [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find((m) => m[1]!.split(",").some((s) => s.trim() === sel))?.[2] ?? "";

  it("gives Play and Stop the spt-btn class, which is at least 44 x 44 px with a visible focus outline", () => {
    const h2 = renderToStaticMarkup(createElement(SongPageTable, { project, record }));
    expect(h2).toMatch(/class="spt-btn spt-play"/);
    expect(h2).toMatch(/class="spt-btn spt-stop"/);
    expect(block(".spt-btn")).toMatch(/min-width:\s*44px/);
    expect(block(".spt-btn")).toMatch(/min-height:\s*44px/);
    expect(block(".spt-btn:focus-visible")).toMatch(/outline:\s*3px solid var\(--amber\)/);
  });
  it("sets no rule that removes a focus outline", () => {
    expect(css).not.toMatch(/outline:\s*(?:none|0)\b/);
  });
  it("adds no control to the Section_Strip: it is a list with no button, link or input", () => {
    const strip = `<ol class="sstrip"`;
    const s = renderToStaticMarkup(createElement(SongPageTable, { project: songProject(), record }));
    const part = s.slice(s.indexOf(strip), s.indexOf("</ol>", s.indexOf(strip)));
    expect(part.length).toBeGreaterThan(0);
    expect(part).not.toMatch(/<(?:button|a|input|select)\b|tabindex/);
  });
});

function scene(name: string, phrase: { start: number; end: number } | null): SceneSlot {
  return { ...emptyScene(name), phrase: phrase === null ? null : { kind: "voice", ...phrase } };
}

/** A Project with Scenes Verse (phrase 10 to 30 s) and Chorus (phrase 40 to 60 s) and three Sections. */
function songProject(): ProjectFile {
  const base = initialProject("r1", 100);
  const scenes: SceneSlot[] = [scene("Verse", { start: 10, end: 30 }), scene("Chorus", { start: 40, end: 60 })];
  while (scenes.length < base.scenes.length) scenes.push(null);
  return {
    ...base,
    scenes,
    song: [
      { sceneIndex: 0, bars: 8 },
      { sceneIndex: 1, bars: 4 },
      { sceneIndex: 0, bars: 1 },
    ],
  } as ProjectFile;
}

describe("SongPageTable strip and Passage marks (better-songs 11, 12, 13)", () => {
  const listeners = new Set<() => void>();
  let state: SongPlayerState;
  const setState = (next: Partial<SongPlayerState>): void => {
    state = { ...state, ...next };
    for (const l of [...listeners]) l();
  };
  const noop = (): void => undefined;
  const fakeTable = (withBuffers: boolean) => ({
    status: "ready",
    state: {
      playing: false,
      tempo: 100,
      mix: { solo: [], mute: [] },
      tracks: [
        { kind: "voice", status: "ready", lock: null, locked: false, stretchFailed: false },
        { kind: "band", status: "loading", lock: null, locked: false, stretchFailed: false },
      ],
    },
    message: "",
    position: () => 0,
    setDesk: noop,
    activateDesk: noop,
    deskNotice: null,
    prime: noop,
    retry: noop,
    stop: noop,
    play: async () => undefined,
    setRecordKey: noop,
    setBanks: noop,
    getBuffers: () => (withBuffers ? new Map([["voice", { duration: 100 }]]) : new Map()),
    sceneTable: {},
  });

  beforeEach(() => {
    listeners.clear();
    state = { playing: false, sectionIndex: 0, barInSection: 0, loopSection: null, override: null } as SongPlayerState;
    h.player = {
      playSong: async () => undefined,
      stopSong: () => setState({ playing: false, sectionIndex: 0 }),
      setLoopSection: noop,
      overrideScene: noop,
      getState: () => state,
      subscribe: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      dispose: noop,
    };
  });
  afterEach(() => {
    h.table = undefined;
    h.player = undefined;
  });

  const mount = (p: ProjectFile, withBuffers = true) => {
    h.table = fakeTable(withBuffers);
    const r = renderHook(() => SongPageTable({ project: p, record }));
    return { r, markup: (): string => renderToStaticMarkup(r.current) };
  };

  it("shows one cell per Section of the shared Project, in order", () => {
    const { r, markup } = mount(songProject());
    const cells = [...markup().matchAll(/<li class="sstrip-cell[^"]*"[\s\S]*?<\/li>/g)].map((m) => m[0]);
    expect(cells).toHaveLength(3);
    expect(cells.map((c) => /sstrip-name">([^<]*)</.exec(c)![1])).toEqual(["Verse", "Chorus", "Verse"]);
    r.unmount();
  });

  it("says 'This song has no sections yet.' for a Project with no Section, and draws no cell", () => {
    const { r, markup } = mount(initialProject("r1", 100));
    expect(markup()).toContain("This song has no sections yet.");
    expect(markup()).not.toContain("sstrip-cell");
    r.unmount();
  });

  it("draws a Passage mark over the lane once its buffer is known, and none before", () => {
    const withBuffers = mount(songProject());
    const out = withBuffers.markup();
    expect(out.match(/class="pm-band"/g)).toHaveLength(2);
    expect(out).toContain("left:10%");
    expect(out).toContain("width:20%");
    expect(out).toContain('<span class="pm-label">B</span>'); // Chorus is Scene B (song-timing: bands show the letter)
    expect(out).toContain("<li>Chorus</li>");
    expect(out.indexOf("pm-layer")).toBeGreaterThan(out.indexOf('data-lane="voice"'));
    withBuffers.r.unmount();

    const without = mount(songProject(), false);
    expect(without.markup()).not.toContain("pm-band");
    without.r.unmount();
  });

  it("highlights the playing Section in the strip and its Passage, and clears both on Stop", () => {
    const { r, markup } = mount(songProject());
    expect(markup()).not.toContain("sstrip-playing");
    expect(markup()).not.toContain('data-active="true"');

    r.act(() => setState({ playing: true, sectionIndex: 1 }));
    const playing = markup();
    const cells = [...playing.matchAll(/<li class="sstrip-cell[^"]*"[\s\S]*?<\/li>/g)].map((m) => m[0]);
    expect(cells.map((c) => c.includes("sstrip-playing"))).toEqual([false, true, false]);
    expect(cells[1]).toContain('aria-current="true"');
    expect(playing.match(/data-active="true"/g)).toHaveLength(1);
    expect(playing).toContain("<li>Chorus (playing)</li>");

    r.act(() => (h.player as { stopSong: () => void }).stopSong());
    const stopped = markup();
    expect(stopped).not.toContain("sstrip-playing");
    expect(stopped).not.toContain("aria-current");
    expect(stopped).not.toContain('data-active="true"');
    expect(stopped).not.toContain("(playing)");
    r.unmount();
  });

  it("keeps the control names while the strip and marks are shown", () => {
    const { r, markup } = mount(songProject());
    expect(markup()).toMatch(/class="spt-btn spt-play"[^>]*>Play</);
    expect(markup()).toMatch(/class="spt-btn spt-stop"[^>]*>Stop</);
    r.unmount();
  });
});

// song-timing part 1: the page puts the song's tempo on its table, by the séance's clamp rule.
describe("SongPageTable tempo (song-timing 1)", () => {
  afterEach(() => {
    h.input = undefined;
  });
  const tempoOf = (tempo: number): number | undefined => {
    renderToStaticMarkup(createElement(SongPageTable, { project: { ...initialProject("r1", 100), tempo }, record }));
    return (h.input as { sessionTempo?: number } | undefined)?.sessionTempo;
  };

  it("builds the table at the song's tempo (118 gives 118, so 4 bars last 8.14 s)", () => {
    expect(tempoOf(118)).toBe(118);
    expect((4 * 240) / tempoOf(118)!).toBeCloseTo(8.136, 3);
  });

  it("uses clampTempo for any tempo, and 90 stays 90", () => {
    fc.assert(
      fc.property(fc.oneof(fc.integer({ min: 0, max: 400 }), fc.double({ min: -1000, max: 1000, noNaN: true })), (tempo) => {
        expect(tempoOf(tempo)).toBe(clampTempo(tempo));
      }),
      { numRuns: 50 },
    );
    expect(tempoOf(90)).toBe(90);
  });
});
