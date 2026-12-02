// Starter wiring (Requirement 19): the button in the empty state and in the More menu, the confirmation,
// the announcement, Undo, no audio, and focus.
// The node harness runs no layout and attaches no refs, so the More menu and the confirm dialog (child
// components) are mounted on their own from the elements the Dance_Card renders, and refs are given fakes.
// The effect in SeanceTable that focuses "Play song" cannot run here; its contract is tested at the level
// of the ref the Dance_Card hands to that button.
import { createElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPattern } from "../../../src/app/audio/grid";
import { emptyScene, SCENE_SLOTS } from "../../../src/app/audio/sceneModel";
import type { Scene, SceneSlot } from "../../../src/app/audio/sceneModel";
import { buildStarter } from "../../../src/app/audio/starter";
import { totalBars } from "../../../src/app/audio/songTimeline";
import type { DeskMix } from "../../../src/app/audio/deskModel";
import type { Starter } from "../../../src/app/audio/starter";
import type { Song } from "../../../src/app/audio/songTimeline";
import type { SongPlayerState } from "../../../src/app/engine/songPlayer";
import { createStore } from "../../../src/app/lib/store";
import type { StorageLike } from "../../../src/app/lib/store";
import { DanceCard } from "../../../src/app/screens/SeanceTable/DanceCard";
import type { DanceCardProps } from "../../../src/app/screens/SeanceTable/DanceCard";
import { StarterConfirm } from "../../../src/app/screens/SeanceTable/StarterConfirm";
import type { UsePhrase } from "../../../src/app/screens/SeanceTable/usePhrase";
import { useProject } from "../../../src/app/screens/SeanceTable/useProject";
import type { UseProject } from "../../../src/app/screens/SeanceTable/useProject";
import { useScenes } from "../../../src/app/screens/SeanceTable/useScenes";
import type { UseScenes } from "../../../src/app/screens/SeanceTable/useScenes";
import type { UseTable } from "../../../src/app/screens/SeanceTable/useTable";
import { scanMarkup } from "../a11y/scan";
import { renderHook } from "../renderHook";
import type { Rendered } from "../renderHook";
import { button, click, findAll, mount, textOf } from "./hookHarness";
import type { Props } from "./hookHarness";

const { say, force } = vi.hoisted(() => ({ say: vi.fn(), force: { intro: false } }));
vi.mock("../../../src/app/components/Announcer", () => ({ say }));
// better-songs R3.6: a natural beat map almost never leaves a Role with no in-range Passage (planTempo keeps moving
// the tempo until one fits), so the one test that needs a mustStretch Role sets the flag on the real plan.
vi.mock("../../../src/app/audio/starterTempo", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../../src/app/audio/starterTempo")>();
  return {
    ...real,
    planTempo: (...args: Parameters<typeof real.planTempo>) => {
      const plan = real.planTempo(...args);
      return force.intro ? { ...plan, mustStretch: { ...plan.mustStretch, intro: true } } : plan;
    },
  };
});

// ---------- Dance_Card ----------

const IDLE: SongPlayerState = { playing: false, sectionIndex: 0, barInSection: 0, loopSection: null, override: null };
const used = (name: string): SceneSlot => ({
  ...emptyScene(name),
  lanes: { voice: { mute: true, solo: false, locked: false } },
});
const noSlots = (): SceneSlot[] => Array.from({ length: SCENE_SLOTS }, () => null);

const cardProps = (over: Partial<DanceCardProps> = {}): DanceCardProps => ({
  song: [],
  slots: noSlots(),
  selectedScene: 0,
  playerState: IDLE,
  onSongChange: () => {},
  onPlaySong: () => {},
  onPlayFrom: () => {},
  onStopSong: () => {},
  onLoopSection: () => {},
  announce: () => {},
  onSummonStarter: () => {},
  ...over,
});

/** Every element in the tree, host or component, in document order. */
function elements(node: ReactNode): ReactElement<Props>[] {
  const out: ReactElement<Props>[] = [];
  const walk = (n: ReactNode): void => {
    if (n === null || n === undefined || typeof n !== "object") return;
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    const el = n as ReactElement<Props>;
    out.push(el);
    walk(el.props?.children);
  };
  walk(node);
  return out;
}
const named = (node: ReactNode, name: string): ReactElement<Props>[] =>
  elements(node).filter((e) => typeof e.type === "function" && e.type.name === name);

const emptyStarterButton = (tree: ReactNode): ReactElement<Props>[] =>
  findAll(tree, (t, p) => t === "button" && p["data-dc-starter"] !== undefined);

const mountChild = (el: ReactElement<Props>) => mount(el.type as unknown as (p: Props) => ReactNode, el.props);

const key = (k: string) => ({ key: k, preventDefault: vi.fn(), stopPropagation: vi.fn() });
const fire = (el: ReactElement<Props>, name: string, e: unknown): void => (el.props[name] as (e: unknown) => void)(e);

describe("Summon a starter: the buttons", () => {
  it("shows the button in the empty state, and not when no handler is given", () => {
    const withHandler = mount(DanceCard, cardProps());
    expect(emptyStarterButton(withHandler.tree())).toHaveLength(1);
    expect(textOf(emptyStarterButton(withHandler.tree())[0])).toBe("Summon a starter");

    const without = mount(DanceCard, cardProps({ onSummonStarter: undefined }));
    expect(emptyStarterButton(without.tree())).toHaveLength(0);
    expect(named(without.tree(), "MoreMenu")).toHaveLength(0);
  });

  it("shows the More menu with the starter item at all times, even with sections", () => {
    const m = mount(DanceCard, cardProps({ song: [{ sceneIndex: 0, bars: 2 }], slots: [used("A"), ...noSlots().slice(1)] }));
    const more = named(m.tree(), "MoreMenu");
    expect(more).toHaveLength(1);
    expect((more[0]!.props["items"] as { label: string }[]).map((i) => i.label)).toEqual(["Summon a starter"]);
    expect(emptyStarterButton(m.tree())).toHaveLength(0);
  });

  it("More reports aria-haspopup and aria-expanded, and opens and closes from the keyboard", () => {
    const card = mount(DanceCard, cardProps());
    const more = mountChild(named(card.tree(), "MoreMenu")[0]!);

    const moreButton = () => button(more.tree(), "More");
    expect(moreButton().props["aria-haspopup"]).toBe("menu");
    expect(moreButton().props["aria-expanded"]).toBe(false);
    expect(findAll(more.tree(), (_t, p) => p["role"] === "menu")).toHaveLength(0);

    // Enter and Space on a button are a click.
    const focusMore = vi.fn();
    (moreButton().props["ref"] as { current: unknown }).current = { focus: focusMore };
    click(moreButton());
    expect(moreButton().props["aria-expanded"]).toBe(true);
    const menuEl = () => findAll(more.tree(), (_t, p) => p["role"] === "menu")[0]!;
    expect(menuEl().props["aria-label"]).toBe("More");
    expect(findAll(more.tree(), (_t, p) => p["role"] === "menuitem").map(textOf)).toEqual(["Summon a starter"]);

    // Escape closes and returns focus to More.
    const esc = key("Escape");
    fire(menuEl(), "onKeyDown", esc);
    expect(esc.preventDefault).toHaveBeenCalled();
    expect(moreButton().props["aria-expanded"]).toBe(false);
    expect(focusMore).toHaveBeenCalledTimes(1);

    // ArrowDown and ArrowUp on the button open it.
    fire(moreButton(), "onKeyDown", key("ArrowDown"));
    expect(moreButton().props["aria-expanded"]).toBe(true);
    fire(menuEl(), "onKeyDown", key("Tab"));
    expect(moreButton().props["aria-expanded"]).toBe(false);
    fire(moreButton(), "onKeyDown", key("ArrowUp"));
    expect(moreButton().props["aria-expanded"]).toBe(true);
  });

  it("choosing the More item runs the starter, and the item closes the menu", () => {
    const onSummonStarter = vi.fn();
    const card = mount(DanceCard, cardProps({ onSummonStarter }));
    const more = mountChild(named(card.tree(), "MoreMenu")[0]!);
    click(button(more.tree(), "More"));
    const item = findAll(more.tree(), (_t, p) => p["role"] === "menuitem")[0]!;
    click(item);
    expect(onSummonStarter).toHaveBeenCalledTimes(1);
    expect(button(more.tree(), "More").props["aria-expanded"]).toBe(false);
  });

  it("the controls are real buttons with no pointer-only handlers", () => {
    const out = renderToStaticMarkup(createElement(DanceCard, cardProps()));
    expect(out).toContain("Summon a starter");
    expect(out).toContain('aria-haspopup="menu"');
    expect(out).toContain('aria-expanded="false"');
    expect(out).not.toContain('role="button"');
  });
});

describe("Summon a starter: the confirmation", () => {
  const withContent: Array<[string, Partial<DanceCardProps>]> = [
    ["a Scene with content", { slots: [used("Verse"), ...noSlots().slice(1)] }],
    ["a Section", { song: [{ sceneIndex: 0, bars: 2 }] }],
  ];

  it("asks nothing on an empty project, from the empty state and from More", () => {
    const onSummonStarter = vi.fn();
    const slots = [emptyScene("A"), ...noSlots().slice(1)]; // a named but empty Scene is not content
    const card = mount(DanceCard, cardProps({ onSummonStarter, slots }));
    click(emptyStarterButton(card.tree())[0]!);
    expect(onSummonStarter).toHaveBeenCalledTimes(1);
    expect(named(card.tree(), "StarterConfirm")).toHaveLength(0);

    const more = mountChild(named(card.tree(), "MoreMenu")[0]!);
    click(button(more.tree(), "More"));
    click(findAll(more.tree(), (_t, p) => p["role"] === "menuitem")[0]!);
    expect(onSummonStarter).toHaveBeenCalledTimes(2);
    expect(named(card.tree(), "StarterConfirm")).toHaveLength(0);
  });

  for (const [what, over] of withContent) {
    it(`asks first when there is ${what}, and changes nothing until Replace`, () => {
      const onSummonStarter = vi.fn();
      const onSongChange = vi.fn();
      const card = mount(DanceCard, cardProps({ onSummonStarter, onSongChange, ...over }));
      const more = mountChild(named(card.tree(), "MoreMenu")[0]!);
      click(button(more.tree(), "More"));
      click(findAll(more.tree(), (_t, p) => p["role"] === "menuitem")[0]!);

      const confirm = named(card.tree(), "StarterConfirm");
      expect(confirm).toHaveLength(1);
      expect(onSummonStarter).not.toHaveBeenCalled();
      expect(onSongChange).not.toHaveBeenCalled();

      const dialog = mountChild(confirm[0]!);
      const dlg = findAll(dialog.tree(), (t) => t === "dialog")[0]!;
      expect(dlg.props["role"]).toBe("dialog");
      expect(dlg.props["aria-labelledby"]).toBeTruthy();
      expect(textOf(dialog.tree())).toContain("Replace your scenes and song?");
      click(button(dialog.tree(), "Replace"));
      expect(onSummonStarter).toHaveBeenCalledTimes(1);
      expect(named(card.tree(), "StarterConfirm")).toHaveLength(0);
    });
  }

  it("Cancel changes nothing and returns focus to the opener", () => {
    const onSummonStarter = vi.fn();
    const onSongChange = vi.fn();
    const song: Song = [{ sceneIndex: 0, bars: 2 }];
    const card = mount(DanceCard, cardProps({ onSummonStarter, onSongChange, song }));
    // The empty-state button is not drawn with sections, so the opener is More.
    const more = mountChild(named(card.tree(), "MoreMenu")[0]!);
    click(button(more.tree(), "More"));
    click(findAll(more.tree(), (_t, p) => p["role"] === "menuitem")[0]!);

    const focused: string[] = [];
    const root = elements(card.tree()).find((e) => e.type === "section")!;
    (root.props["ref"] as { current: unknown }).current = {
      querySelector: (sel: string) => ({ focus: () => focused.push(sel) }),
    };
    const dialog = mountChild(named(card.tree(), "StarterConfirm")[0]!);
    click(button(dialog.tree(), "Cancel"));
    expect(named(card.tree(), "StarterConfirm")).toHaveLength(0);
    expect(onSummonStarter).not.toHaveBeenCalled();
    expect(onSongChange).not.toHaveBeenCalled();
    expect(focused).toEqual(["[aria-haspopup]"]);
  });

  it("Cancel from the empty-state button returns focus to that button, and Escape is Cancel", () => {
    const onSummonStarter = vi.fn();
    const card = mount(DanceCard, cardProps({ onSummonStarter, slots: [used("Verse"), ...noSlots().slice(1)] }));
    click(emptyStarterButton(card.tree())[0]!);
    const focused: string[] = [];
    const root = elements(card.tree()).find((e) => e.type === "section")!;
    (root.props["ref"] as { current: unknown }).current = {
      querySelector: (sel: string) => ({ focus: () => focused.push(sel) }),
    };
    const dialog = mountChild(named(card.tree(), "StarterConfirm")[0]!);
    const dlg = findAll(dialog.tree(), (t) => t === "dialog")[0]!;
    const prevent = vi.fn();
    fire(dlg, "onCancel", { preventDefault: prevent });
    expect(prevent).toHaveBeenCalled();
    expect(focused).toEqual(["[data-dc-starter]"]);
    expect(named(card.tree(), "StarterConfirm")).toHaveLength(0);
    expect(onSummonStarter).not.toHaveBeenCalled();
  });

  it("the dialog names Cancel and Replace and passes the accessibility scan", () => {
    const out = renderToStaticMarkup(createElement(StarterConfirm, { onReplace: () => {}, onCancel: () => {} }));
    expect(out).toContain("Cancel");
    expect(out).toContain("Replace");
    expect(scanMarkup(out)).toEqual([]);
  });
});

describe("Summon a starter: focus and the scan", () => {
  it("hands the ref to the Play song button, so the caller can move focus there", () => {
    const playSongRef = { current: null };
    const card = mount(DanceCard, cardProps({ playSongRef }));
    expect(button(card.tree(), "Play song").props["ref"]).toBe(playSongRef);
  });

  it("the Dance_Card with the starter controls passes the accessibility scan, empty and with sections", () => {
    const empty = renderToStaticMarkup(createElement(DanceCard, cardProps()));
    expect(scanMarkup(empty)).toEqual([]);
    const full = renderToStaticMarkup(
      createElement(DanceCard, cardProps({ song: [{ sceneIndex: 0, bars: 2 }], slots: [used("Verse"), ...noSlots().slice(1)] })),
    );
    expect(scanMarkup(full)).toEqual([]);
  });
});

// ---------- useScenes ----------

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

interface Wired {
  project: UseProject;
  scenes: UseScenes;
}

interface Fixture {
  h: Rendered<Wired>;
  calls: string[];
  /** Every call to project.setMix, in order. */
  mixCalls: DeskMix[];
  /** Every call to the table's setTempo, in order. */
  tempoCalls: number[];
}

const BUFFER_SECONDS = 121;

function mountScenes(): Fixture {
  const calls: string[] = [];
  const mixCalls: DeskMix[] = [];
  const tempoCalls: number[] = [];
  const state = {
    playing: false,
    tempo: 90,
    mix: { solo: [], mute: [] },
    tracks: [{ kind: "voice", label: "Voice", status: "ready", locked: false, lock: null, stretchFailed: false, audible: true }],
    pattern: emptyPattern(),
    step: null,
    phrase: null,
    padsReady: false,
    padsBusy: false,
    loop: false,
    masterVolume: 1,
    audioError: null,
  };
  const rec = (name: string) => (): void => {
    calls.push(name);
  };
  const table = {
    status: "ready",
    state,
    setTempo: (bpm: number) => {
      state.tempo = bpm;
      tempoCalls.push(bpm);
      calls.push("setTempo");
    },
    getBuffers: () => new Map([["voice", { duration: BUFFER_SECONDS }]]),
    sceneTable: {
      getState: () => state,
      onNextBoundary: () => () => undefined,
      setMix: rec("setMix"),
      lockTrack: async (kind: string) => {
        calls.push(`lock:${kind}`);
      },
      unlockTrack: async (kind: string) => {
        calls.push(`unlock:${kind}`);
      },
      setPhrase: async () => "ok",
      setPattern: rec("setPattern"),
      setPadSteps: rec("setPadSteps"),
      setSynthParts: rec("setSynthParts"),
      resetSynthSequence: rec("resetSynthSequence"),
    },
  } as unknown as UseTable;
  const phrase = { adopt: vi.fn() } as unknown as UsePhrase;
  const store = createStore(new MemoryStorage());
  const h = renderHook<Wired>(() => {
    const project = useProject({ recordId: "rec-1", store });
    // The hook sees the project with setMix counted; the state still changes through the real setter.
    const counted: UseProject = {
      ...project,
      setMix: (v) => {
        mixCalls.push(typeof v === "function" ? v(project.mix) : v);
        project.setMix(v);
      },
    };
    const scenes = useScenes({ table, phrase, project: counted, laneKinds: ["voice"], withheldKinds: [] });
    return { project, scenes };
  });
  return { h, calls, mixCalls, tempoCalls };
}

/** A beat-mapped record: 240 beats at 120 BPM (120 s), so Passages fit the fake table's 121 s buffer. */
const BEATS = Array.from({ length: 240 }, (_, i) => i * 0.5);
const starterFrom = (take = 1): Starter =>
  buildStarter({
    recordKey: null,
    tempo: 90,
    phrase: null,
    take,
    recordId: "rec-1",
    stems: [{ kind: "voice", greyed: false }],
    lanes: [{ kind: "voice", greyed: false, beats: BEATS, durationSeconds: 120.5, slices: null }],
  });

const said = (): string[] => say.mock.calls.map((c) => String(c[0]));
const withPhrase = (name: string, start = 1): Scene => ({ ...emptyScene(name), phrase: { kind: "voice", start, end: start + 1 } });

function load(f: Fixture, slots: SceneSlot[], song: Song): void {
  const full: SceneSlot[] = [...slots];
  while (full.length < SCENE_SLOTS) full.push(null);
  f.h.current.project.setScenes(full);
  f.h.current.project.setSong(song);
}

describe("Summon a starter: applying it", () => {
  const realContext = (globalThis as { AudioContext?: unknown }).AudioContext;
  let contextCtor: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    say.mockClear();
    contextCtor = vi.fn();
    (globalThis as { AudioContext?: unknown }).AudioContext = contextCtor;
  });
  afterEach(() => {
    (globalThis as { AudioContext?: unknown }).AudioContext = realContext;
  });

  it("replaces Scenes A to D and the Song, selects Scene A, and announces real numbers", async () => {
    const f = mountScenes();
    const starter = starterFrom();
    expect(starter.fallback).toBe(false);
    f.h.current.scenes.onSelect(2);
    await settle();
    say.mockClear();

    f.h.current.scenes.applyStarter(starter);
    await settle();

    expect(f.h.current.project.scenes.slice(0, 4)).toEqual([...starter.scenes]);
    expect(f.h.current.project.song).toEqual(starter.song);
    expect(f.h.current.scenes.selected).toBe(0);
    expect(f.h.current.scenes.undoLabel).toBe("starter");
    // An empty project has nothing to restore, so no Undo hint follows.
    expect(said()).toEqual([`Starter summoned: 4 scenes, ${totalBars(starter.song)} bars, ${Math.round(starter.tempo)} BPM`]);
  });

  it("sets the tempo and the Mix exactly once, and names the Undo hint after the numbers when there was a song", async () => {
    const f = mountScenes();
    load(f, [withPhrase("Verse")], [{ sceneIndex: 0, bars: 4 }]);
    await settle();
    f.tempoCalls.length = 0;
    f.mixCalls.length = 0;
    say.mockClear();
    const starter = starterFrom();
    expect(starter.tempo).not.toBe(90);

    f.h.current.scenes.applyStarter(starter);
    await settle();

    expect(f.tempoCalls).toEqual([starter.tempo]);
    expect(f.mixCalls).toEqual([starter.mix]);
    expect(f.h.current.project.mix).toEqual(starter.mix);
    expect(said()).toEqual([
      `Starter summoned: 4 scenes, ${totalBars(starter.song)} bars, ${Math.round(starter.tempo)} BPM. Press Undo to restore your song.`,
    ]);
  });

  it("a beat-mapped starter leaves every Lane of every Scene unlocked and applies nothing out of range", async () => {
    const f = mountScenes();
    const starter = starterFrom();
    f.h.current.scenes.applyStarter(starter);
    await settle();
    for (const scene of starter.scenes) {
      for (const lane of Object.values(scene.lanes)) expect(lane.locked).toBe(false);
    }
    expect(f.calls.filter((c) => c.startsWith("lock:"))).toEqual([]);
    // The fixture buffer is as long as the record the starter was built from, so no phrase is out of range.
    expect(said().filter((m) => m.includes("out of range"))).toEqual([]);
  });

  it("a Role with mustStretch gets locked Lanes and every other Scene's Lanes stay unlocked", async () => {
    force.intro = true;
    let starter: Starter;
    try {
      starter = starterFrom();
    } finally {
      force.intro = false;
    }
    expect(Object.values(starter.scenes[0]!.lanes).length).toBeGreaterThan(0);
    for (const lane of Object.values(starter.scenes[0]!.lanes)) expect(lane.locked).toBe(true);
    for (const scene of starter.scenes.slice(1)) {
      for (const lane of Object.values(scene.lanes)) expect(lane.locked).toBe(false);
    }

    // Scene A is the one applied, so the table is asked to lock the voice Lane.
    const f = mountScenes();
    f.h.current.scenes.applyStarter(starter);
    await settle();
    expect(f.calls).toContain("lock:voice");
  });
  it("starts no playback and creates no audio context", async () => {
    const f = mountScenes();
    f.h.current.scenes.applyStarter(starterFrom());
    await settle();
    expect(contextCtor).not.toHaveBeenCalled();
    // The table's transport is not in the fake: any play, prime or start call would have thrown.
    expect(f.calls.filter((c) => /play|prime|start/i.test(c))).toEqual([]);
  });

  it("Undo restores every Scene and the Song exactly, and announces it", async () => {
    const f = mountScenes();
    const scenes: SceneSlot[] = [withPhrase("Verse"), null, withPhrase("Chorus", 3)];
    const song: Song = [{ sceneIndex: 0, bars: 4 }, { sceneIndex: 2, bars: 8 }];
    load(f, scenes, song);
    await settle();
    const before = structuredClone(f.h.current.project.scenes);

    f.h.current.scenes.applyStarter(starterFrom());
    await settle();
    expect(f.h.current.project.scenes).not.toEqual(before);
    expect(f.h.current.scenes.canUndo).toBe(true);
    say.mockClear();

    f.h.current.scenes.onUndo();
    await settle();
    expect(f.h.current.project.scenes).toEqual(before);
    expect(f.h.current.project.song).toEqual(song);
    expect(f.h.current.scenes.canUndo).toBe(false);
    expect(said()).toEqual(["Undid the starter. Your scenes and song are back."]);
  });

  it("Undo puts back the tempo and the Mix the project had before the starter", async () => {
    const f = mountScenes();
    load(f, [withPhrase("Verse")], [{ sceneIndex: 0, bars: 4 }]);
    await settle();
    const mixBefore = structuredClone(f.h.current.project.mix);
    const starter = starterFrom();
    expect(starter.mix).not.toEqual(mixBefore);
    f.h.current.scenes.applyStarter(starter);
    await settle();
    expect(f.h.current.project.mix).toEqual(starter.mix);
    f.tempoCalls.length = 0;
    f.mixCalls.length = 0;

    f.h.current.scenes.onUndo();
    await settle();
    expect(f.tempoCalls).toEqual([90]);
    expect(f.mixCalls).toEqual([mixBefore]);
    expect(f.h.current.project.mix).toEqual(mixBefore);
  });

  it("a newer destructive action replaces the starter's Undo, and a starter replaces an earlier Undo", async () => {
    const f = mountScenes();
    f.h.current.scenes.applyStarter(starterFrom());
    await settle();
    const afterStarter = structuredClone(f.h.current.project.scenes);

    f.h.current.scenes.onClear();
    await settle();
    expect(f.h.current.scenes.undoLabel).toBe("clear");
    f.h.current.scenes.onUndo();
    await settle();
    // Undo undid the clear only; the starter is still in place and there is nothing more to undo.
    expect(f.h.current.project.scenes).toEqual(afterStarter);
    expect(f.h.current.project.song.length).toBe(starterFrom().song.length);
    expect(f.h.current.scenes.canUndo).toBe(false);

    f.h.current.scenes.onClear();
    await settle();
    expect(f.h.current.scenes.undoLabel).toBe("clear");
    f.h.current.scenes.applyStarter(starterFrom(2));
    await settle();
    expect(f.h.current.scenes.undoLabel).toBe("starter");
    f.h.current.scenes.onUndo();
    await settle();
    expect(f.h.current.scenes.canUndo).toBe(false);
  });
});
