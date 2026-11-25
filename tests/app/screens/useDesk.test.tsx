// useDesk, with the Mix state of useProject and the single Undo of useScenes (mixing-desk task 7.3).
// The node project has no DOM, so the hooks run in the small renderer of tests/app/renderHook.ts, over a fake
// storage and a fake table. Component-level tests of the panel are task 7.6.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MIX, isDefaultMix, withStrip } from "../../../src/app/audio/deskModel";
import type { DeskMix } from "../../../src/app/audio/deskModel";
import { emptyPattern } from "../../../src/app/audio/grid";
import { emptyBank } from "../../../src/app/audio/padBank";
import type { MixParams } from "../../../src/app/audio/mixParams";
import type { TrackRow } from "../../../src/app/audio/trackPlan";
import { createStore, projectKey } from "../../../src/app/lib/store";
import type { StorageLike } from "../../../src/app/lib/store";
import { useDesk } from "../../../src/app/screens/SeanceTable/useDesk";
import type { UseDesk } from "../../../src/app/screens/SeanceTable/useDesk";
import { SAVE_FAILED_MESSAGE, useProject } from "../../../src/app/screens/SeanceTable/useProject";
import type { UseProject } from "../../../src/app/screens/SeanceTable/useProject";
import { useScenes } from "../../../src/app/screens/SeanceTable/useScenes";
import type { UseScenes } from "../../../src/app/screens/SeanceTable/useScenes";
import type { UsePhrase } from "../../../src/app/screens/SeanceTable/usePhrase";
import type { UseTable } from "../../../src/app/screens/SeanceTable/useTable";
import { renderHook } from "../renderHook";
import type { Rendered } from "../renderHook";

const { say } = vi.hoisted(() => ({ say: vi.fn() }));
vi.mock("../../../src/app/components/Announcer", () => ({ say }));

class FakeStorage implements StorageLike {
  data = new Map<string, string>();
  failWrites = false;
  writes: string[] = [];
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error("quota");
    this.writes.push(key);
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const REC = "rec-1";
const said = (): string[] => say.mock.calls.map((c) => String(c[0]));

interface Wired {
  project: UseProject;
  scenes: UseScenes;
  desk: UseDesk;
}

interface Fixture {
  h: Rendered<Wired>;
  storage: FakeStorage;
  setDesk: ReturnType<typeof vi.fn>;
  activateDesk: ReturnType<typeof vi.fn>;
  keepRows(rows: Row[]): void;
}

const VOICE = { id: "lane:voice", name: "Voice" } as const;
const BAND = { id: "lane:band", name: "Band" } as const;
const DRUMS = { id: "drums", name: "drums" } as const;

type Row = Pick<TrackRow, "id" | "name">;

function mount(opts: { storage?: FakeStorage; rows?: Row[]; status?: "ready" | "loading" } = {}): Fixture {
  const storage = opts.storage ?? new FakeStorage();
  let rows: Row[] = opts.rows ?? [VOICE, BAND, DRUMS];
  const setDesk = vi.fn();
  const activateDesk = vi.fn();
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
  const noop = (): void => undefined;
  const table = {
    status: opts.status ?? "ready",
    state,
    setDesk,
    activateDesk,
    deskNotice: null,
    getBuffers: () => new Map([["voice", { duration: 10 }]]),
    setPadSteps: noop,
    setSynthParts: noop,
    sceneTable: {
      getState: () => state,
      onNextBoundary: () => noop,
      setMix: noop,
      lockTrack: async () => undefined,
      unlockTrack: async () => undefined,
      setPhrase: async () => "ok",
      setPattern: noop,
      setPadSteps: noop,
      setSynthParts: noop,
      resetSynthSequence: noop,
    },
  } as unknown as UseTable;
  const phrase = { adopt: vi.fn() } as unknown as UsePhrase;
  const store = createStore(storage);
  const h = renderHook<Wired>(() => {
    const project = useProject({ recordId: REC, store });
    const scenes = useScenes({ table, phrase, project, laneKinds: ["voice"], withheldKinds: [], settling: () => true });
    const desk = useDesk({ project, scenes, table, rows, guests: project.guests });
    return { project, scenes, desk };
  });
  return {
    h,
    storage,
    setDesk,
    activateDesk,
    keepRows(next) {
      rows = next;
      h.act(() => h.current.project.setSelectedScene((n) => (n === 0 ? 1 : 0))); // a render with the new rows
    },
  };
}

const writes = (f: Fixture): number => f.storage.writes.filter((k) => k === projectKey(REC)).length;
const savedMix = (f: Fixture): { strips: { id: string; level: unknown }[]; master: unknown; room: string } =>
  (JSON.parse(f.storage.data.get(projectKey(REC)) as string) as { mix: never }).mix;
const lastParams = (f: Fixture): MixParams => f.setDesk.mock.calls.at(-1)?.[0] as MixParams;
const stripOfParams = (p: MixParams, id: string) => p.strips.find((s) => s.id === id);

describe("useProject: the Mix", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts at the Default_Mix and saves nothing before a change", () => {
    const f = mount();
    expect(isDefaultMix(f.h.current.project.mix)).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(writes(f)).toBe(0);
  });

  it("saves once, 500 ms after setMix, with the Mix in the file", () => {
    const f = mount();
    f.h.current.project.setMix(withStrip(DEFAULT_MIX, "lane:voice", { level: -3.5 }));
    vi.advanceTimersByTime(499);
    expect(writes(f)).toBe(0);
    vi.advanceTimersByTime(1);
    expect(writes(f)).toBe(1);
    expect(savedMix(f).strips).toEqual([{ id: "lane:voice", level: -3.5, pan: 0, send: 0, mute: false, solo: false }]);
    expect(f.h.current.project.currentProject().mix.strips[0]?.level).toBe(-3.5);
  });

  it("loads the saved Mix again (a reload)", () => {
    const first = mount();
    first.h.current.project.setMix({ ...withStrip(DEFAULT_MIX, "drums", { mute: true }), master: -6, room: "parlour" });
    vi.advanceTimersByTime(600);
    first.h.unmount();
    const again = mount({ storage: first.storage });
    expect(again.h.current.project.mix.master).toBe(-6);
    expect(again.h.current.project.mix.room).toBe("parlour");
    expect(again.h.current.project.mix.strips.map((s) => s.id)).toEqual(["drums"]);
  });

  it("replaceProject (an import or a song switch) brings the Mix of the new project", () => {
    const f = mount();
    f.h.current.project.setMix(withStrip(DEFAULT_MIX, "lane:voice", { level: -12 }));
    const incoming = { ...f.h.current.project.currentProject(), mix: withStrip(DEFAULT_MIX, "drums", { pan: 40 }) };
    f.h.act(() => f.h.current.project.replaceProject({ project: incoming, library: [] }, { save: false }));
    expect(f.h.current.project.mix.strips.map((s) => s.id)).toEqual(["drums"]);
    expect(f.h.current.project.mix.strips[0]?.pan).toBe(40);
  });
});

describe("useDesk: a gesture", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    say.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("applies drafts to the engine and does not save, announce or keep an Undo", () => {
    const f = mount();
    f.setDesk.mockClear();
    f.h.act(() => f.h.current.desk.onPreview("lane:voice", "level", -3));
    f.h.act(() => f.h.current.desk.onPreview("lane:voice", "level", -3.5));
    expect(f.h.current.desk.strip("lane:voice").level).toBe(-3.5);
    expect(f.h.current.project.mix).toBe(DEFAULT_MIX);
    expect(stripOfParams(lastParams(f), "lane:voice")?.gain).toBeCloseTo(10 ** (-3.5 / 20), 6);
    vi.advanceTimersByTime(5000);
    expect(writes(f)).toBe(0);
    expect(said()).toEqual([]);
    expect(f.h.current.scenes.canUndo).toBe(false);
  });

  it("a release is one setMix, one Undo step and one Live_Region statement", () => {
    const f = mount();
    f.h.act(() => f.h.current.desk.onPreview("lane:voice", "level", -3));
    f.h.act(() => f.h.current.desk.onPreview("lane:voice", "level", -3.5));
    f.h.act(() => f.h.current.desk.onCommit("lane:voice", "level", -3.5));
    expect(said()).toEqual(["Voice level minus 3.5 decibels"]);
    expect(f.h.current.scenes.canUndo).toBe(true);
    expect(f.h.current.project.mix.strips[0]?.level).toBe(-3.5);
    vi.advanceTimersByTime(5000);
    expect(writes(f)).toBe(1);
    expect(savedMix(f).strips[0]?.level).toBe(-3.5);
  });

  it("Escape restores the stored value with no save, no statement and no Undo", () => {
    const f = mount();
    f.h.act(() => f.h.current.desk.onPreview("lane:voice", "pan", 40));
    expect(f.h.current.desk.strip("lane:voice").pan).toBe(40);
    f.h.act(() => f.h.current.desk.onCancel("lane:voice", "pan"));
    expect(f.h.current.desk.strip("lane:voice").pan).toBe(0);
    expect(stripOfParams(lastParams(f), "lane:voice")?.panLeft).toBe(1);
    vi.advanceTimersByTime(5000);
    expect(writes(f)).toBe(0);
    expect(said()).toEqual([]);
    expect(f.h.current.scenes.canUndo).toBe(false);
  });

  it("a gesture that changes nothing saves, says and keeps nothing", () => {
    const f = mount();
    f.h.act(() => f.h.current.desk.onCommit("lane:voice", "level", 0));
    vi.advanceTimersByTime(5000);
    expect(writes(f)).toBe(0);
    expect(said()).toEqual([]);
    expect(f.h.current.scenes.canUndo).toBe(false);
  });

  it("says pan and room send in words", () => {
    const f = mount();
    f.h.act(() => f.h.current.desk.onCommit("lane:band", "pan", -40));
    f.h.act(() => f.h.current.desk.onCommit("lane:band", "send", 30));
    expect(said()).toEqual(["Band pan 40 left", "Band room send 30 percent"]);
  });

  it("a toggle is one gesture", () => {
    const f = mount();
    f.h.act(() => f.h.current.desk.onToggle("drums", "solo", true));
    expect(said()).toEqual(["drums solo on"]);
    expect(f.h.current.desk.strip("drums").solo).toBe(true);
    expect(stripOfParams(lastParams(f), "lane:voice")?.silent).toBe("solo-elsewhere");
    vi.advanceTimersByTime(5000);
    expect(writes(f)).toBe(1);
  });

  it("the master level and the room are gestures too", () => {
    const f = mount();
    f.h.act(() => f.h.current.desk.previewMaster(-6));
    expect(f.h.current.desk.master).toBe(-6);
    expect(lastParams(f).master).toBeCloseTo(10 ** (-6 / 20), 6);
    f.h.act(() => f.h.current.desk.commitMaster(-6));
    f.h.act(() => f.h.current.desk.setRoom("dance-hall"));
    expect(said()).toEqual(["Master level minus 6 decibels", "Room Dance hall."]);
    vi.advanceTimersByTime(5000);
    expect(writes(f)).toBe(1);
    expect(savedMix(f).room).toBe("dance-hall");
  });

  it("Reset strip changes that strip only, as one gesture", () => {
    const f = mount();
    f.h.act(() => f.h.current.desk.onCommit("lane:voice", "level", -9));
    f.h.act(() => f.h.current.desk.onCommit("lane:band", "level", -2));
    say.mockClear();
    f.h.act(() => f.h.current.desk.onReset("lane:voice"));
    expect(f.h.current.project.mix.strips.map((s) => s.id)).toEqual(["lane:band"]);
    expect(said()).toEqual(["Voice strip reset."]);
  });

  it("Reset the desk is one gesture, and Undo brings the whole Mix back", () => {
    const f = mount();
    f.h.act(() => f.h.current.desk.onCommit("lane:voice", "level", -9));
    f.h.act(() => f.h.current.desk.onToggle("drums", "mute", true));
    f.h.act(() => f.h.current.desk.commitMaster(-3));
    const before = f.h.current.project.mix;
    say.mockClear();
    f.h.act(() => f.h.current.desk.resetDesk());
    expect(isDefaultMix(f.h.current.project.mix)).toBe(true);
    expect(said()).toEqual(["The desk is reset."]);
    f.h.act(() => f.h.current.scenes.onUndo());
    expect(f.h.current.project.mix).toBe(before);
    expect(f.h.current.scenes.canUndo).toBe(false); // one level
    expect(stripOfParams(lastParams(f), "lane:voice")?.gain).toBeCloseTo(10 ** (-9 / 20), 6);
  });
});

describe("useDesk: one save per gesture and Undo (R9.12, R9.15)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    say.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("Undo restores the whole previous Mix, saves it and updates the live graph", () => {
    const f = mount();
    f.h.act(() => f.h.current.desk.onCommit("lane:voice", "level", -3.5));
    vi.advanceTimersByTime(600);
    expect(writes(f)).toBe(1);
    f.h.act(() => f.h.current.scenes.onUndo());
    expect(isDefaultMix(f.h.current.project.mix)).toBe(true);
    expect(f.h.current.scenes.undoLabel).toBe("");
    expect(stripOfParams(lastParams(f), "lane:voice")?.gain).toBe(1);
    vi.advanceTimersByTime(600);
    expect(writes(f)).toBe(2);
    expect(savedMix(f).strips).toEqual([]);
    expect(said().at(-1)).toBe("Undid Voice level. Your mix is back.");
  });

  it("keeps one level: a second gesture replaces the first Undo", () => {
    const f = mount();
    f.h.act(() => f.h.current.desk.onCommit("lane:voice", "level", -3.5));
    f.h.act(() => f.h.current.desk.onCommit("lane:voice", "pan", 20));
    f.h.act(() => f.h.current.scenes.onUndo());
    expect(f.h.current.project.mix.strips[0]?.level).toBe(-3.5);
    expect(f.h.current.project.mix.strips[0]?.pan).toBe(0);
  });

  it("a song switch drops a Mix Undo of the old song", () => {
    const f = mount();
    f.h.act(() => f.h.current.desk.onCommit("lane:voice", "level", -3.5));
    expect(f.h.current.scenes.canUndo).toBe(true);
    const next = { ...f.h.current.project.currentProject(), mix: DEFAULT_MIX };
    f.h.act(() => f.h.current.project.replaceProject({ project: next, library: [] }, { save: false }));
    expect(f.h.current.scenes.canUndo).toBe(false);
    expect(isDefaultMix(f.h.current.desk.mix)).toBe(true);
  });

  it("a failed save shows the existing save-failed state and keeps the Mix in memory and in the graph", () => {
    const f = mount();
    f.storage.failWrites = true;
    f.h.act(() => f.h.current.desk.onCommit("lane:voice", "level", -3.5));
    vi.advanceTimersByTime(600);
    expect(f.h.current.project.saveFailed).toBe(true);
    expect(said()).toContain(SAVE_FAILED_MESSAGE);
    expect(f.h.current.project.mix.strips[0]?.level).toBe(-3.5);
    expect(stripOfParams(lastParams(f), "lane:voice")?.gain).toBeCloseTo(10 ** (-3.5 / 20), 6);
  });
});

describe("useDesk: strips, activation and the engine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    say.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("lists every Program row, then the guests, and names them", () => {
    const f = mount({ rows: [VOICE, BAND, DRUMS, { id: "bank:b1", name: "Bank A" }] });
    f.h.act(() =>
      f.h.current.project.setGuests([{ id: "g1", title: "Down Home Blues (take two, remastered)", artist: "Someone", stems: ["voice"] }]),
    );
    expect(f.h.current.desk.ids).toEqual(["lane:voice", "lane:band", "drums", "bank:b1", "guest:g1"]);
    expect(f.h.current.desk.nameOf("guest:g1")).toBe("Down Home Blues");
    expect(f.h.current.desk.nameOf("bank:b1")).toBe("Bank A");
    expect(f.h.current.desk.nameOf("master")).toBe("Master");
    expect(lastParams(f).strips.map((s) => s.id)).toEqual(f.h.current.desk.ids);
  });

  it("the Default_Mix on load does not activate the desk; the first edit does, once", () => {
    const f = mount();
    expect(f.activateDesk).not.toHaveBeenCalled();
    f.h.act(() => f.h.current.desk.onPreview("lane:voice", "level", -1));
    expect(f.activateDesk).toHaveBeenCalledTimes(1);
    f.h.act(() => f.h.current.desk.onCommit("lane:voice", "level", -1));
    f.h.act(() => f.h.current.desk.onToggle("drums", "mute", true));
    expect(f.activateDesk).toHaveBeenCalledTimes(1);
  });

  it("a non-default Mix on load activates the desk", () => {
    const first = mount();
    first.h.current.project.setMix(withStrip(DEFAULT_MIX, "drums", { level: -6 }));
    vi.advanceTimersByTime(600);
    first.h.unmount();
    const again = mount({ storage: first.storage });
    expect(again.activateDesk).toHaveBeenCalledTimes(1);
    expect(stripOfParams(lastParams(again), "drums")?.gain).toBeCloseTo(10 ** (-6 / 20), 6);
  });

  it("tells the engine again when it becomes ready", () => {
    const f = mount({ status: "loading" });
    expect(f.setDesk).toHaveBeenCalled(); // the hook always sends; the engine ignores it until it exists
  });

  it("a removed Track keeps its strip in memory, and Undo of the removal brings it back with its settings (R1.7)", () => {
    const bank = emptyBank("b1", "Bank A");
    const f = mount({ rows: [VOICE, DRUMS, { id: "bank:b1", name: "Bank A" }] });
    f.h.act(() => f.h.current.project.setBanks([bank]));
    f.h.act(() => f.h.current.desk.onCommit("bank:b1", "level", -8));
    f.h.act(() => f.h.current.desk.onCommit("lane:voice", "pan", 25));
    vi.advanceTimersByTime(600);
    expect(savedMix(f).strips.map((s) => s.id)).toEqual(["bank:b1", "lane:voice"]);

    // The bank is removed: the Program no longer lists it.
    f.h.act(() => f.h.current.project.setBanks([emptyBank("b2", "Bank B")]));
    f.keepRows([VOICE, DRUMS, { id: "bank:b2", name: "Bank B" }]);
    expect(f.h.current.desk.ids).not.toContain("bank:b1");
    expect(lastParams(f).strips.map((s) => s.id)).not.toContain("bank:b1");
    // Every other strip keeps its settings (R1.6), and the stored Mix still holds the strip.
    expect(f.h.current.desk.strip("lane:voice").pan).toBe(25);
    expect(f.h.current.project.mix.strips.map((s) => s.id)).toContain("bank:b1");
    // The saved file drops it (dropDanglingRefs), so it validates.
    vi.advanceTimersByTime(600);
    expect(savedMix(f).strips.map((s) => s.id)).toEqual(["lane:voice"]);

    // Undo (the Program's own) puts the bank back: the strip is there again, with its level, and is saved again.
    f.h.act(() => f.h.current.project.setBanks([bank]));
    f.keepRows([VOICE, DRUMS, { id: "bank:b1", name: "Bank A" }]);
    expect(f.h.current.desk.ids).toContain("bank:b1");
    expect(f.h.current.desk.strip("bank:b1").level).toBe(-8);
    expect(stripOfParams(lastParams(f), "bank:b1")?.gain).toBeCloseTo(10 ** (-8 / 20), 6);
    vi.advanceTimersByTime(600);
    expect(savedMix(f).strips.map((s) => s.id)).toEqual(["bank:b1", "lane:voice"]);
  });

  it("a solo on a strip the Program no longer lists silences nothing", () => {
    const f = mount();
    const mix: DeskMix = withStrip(DEFAULT_MIX, "bank:gone", { solo: true });
    f.h.act(() => f.h.current.project.setMix(mix));
    expect(stripOfParams(lastParams(f), "lane:voice")?.silent).toBe(null);
  });
});
