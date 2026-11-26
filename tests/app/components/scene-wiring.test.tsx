// Scene wiring: useScenes driven with a fake table, a fake phrase hook and a real useProject over a fake store.
// Covers Clear + Undo, the single-level Undo, Duplicate when all 8 slots are full, Delete of the only scene,
// and the announcement of each action.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPattern } from "../../../src/app/audio/grid";
import { emptyScene, isEmptyScene, SCENE_SLOTS } from "../../../src/app/audio/sceneModel";
import type { Scene, SceneSlot } from "../../../src/app/audio/sceneModel";
import { createStore } from "../../../src/app/lib/store";
import type { StorageLike } from "../../../src/app/lib/store";
import { useProject } from "../../../src/app/screens/SeanceTable/useProject";
import type { UseProject } from "../../../src/app/screens/SeanceTable/useProject";
import { useScenes } from "../../../src/app/screens/SeanceTable/useScenes";
import type { UseScenes } from "../../../src/app/screens/SeanceTable/useScenes";
import type { UsePhrase } from "../../../src/app/screens/SeanceTable/usePhrase";
import type { UseTable } from "../../../src/app/screens/SeanceTable/useTable";
import { renderHook } from "../renderHook";
import type { Rendered } from "../renderHook";

const { say } = vi.hoisted(() => ({ say: vi.fn() }));
vi.mock("../../../src/app/components/Announcer", () => ({ say }));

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
  setPhrase: ReturnType<typeof vi.fn>;
}

function mount(): Fixture {
  const calls: string[] = [];
  const setPhrase = vi.fn(async () => "ok");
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
    getBuffers: () => new Map([["voice", { duration: 10 }]]),
    sceneTable: {
      getState: () => state,
      onNextBoundary: () => () => undefined,
      setMix: rec("setMix"),
      lockTrack: async () => undefined,
      unlockTrack: async () => undefined,
      setPhrase,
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
    const scenes = useScenes({ table, phrase, project, laneKinds: ["voice"], withheldKinds: [] });
    return { project, scenes };
  });
  return { h, calls, setPhrase };
}

const withPhrase = (name: string, start = 1): Scene => ({ ...emptyScene(name), phrase: { kind: "voice", start, end: start + 1 } });

function load(f: Fixture, slots: SceneSlot[]): void {
  const full: SceneSlot[] = [...slots];
  while (full.length < SCENE_SLOTS) full.push(null);
  f.h.current.project.setScenes(full);
}

const slot = (f: Fixture, i: number): SceneSlot => f.h.current.project.scenes[i] ?? null;
const said = (): string[] => say.mock.calls.map((c) => String(c[0]));

describe("Scene wiring", () => {
  beforeEach(() => {
    say.mockClear();
  });

  it("Clear keeps the name and Undo restores the whole Scene", async () => {
    const f = mount();
    const original = withPhrase("Verse");
    load(f, [original]);
    await settle();

    f.h.current.scenes.onClear();
    await settle();
    const cleared = slot(f, 0) as Scene;
    expect(cleared.name).toBe("Verse");
    expect(isEmptyScene(cleared)).toBe(true);
    expect(f.h.current.scenes.canUndo).toBe(true);
    expect(f.h.current.scenes.undoLabel).toBe("clear");
    expect(f.setPhrase).toHaveBeenLastCalledWith(null);
    expect(said()).toContain("Scene A, Verse cleared. Undo is available.");

    f.h.current.scenes.onUndo();
    await settle();
    expect(slot(f, 0)).toEqual(original);
    expect(f.h.current.scenes.canUndo).toBe(false);
    expect(f.setPhrase).toHaveBeenLastCalledWith({ kind: "voice", start: 1, end: 2 });
    expect(said()).toContain("Undid clear of scene A.");
  });

  it("a second destructive action replaces the Undo", async () => {
    const f = mount();
    const verse = withPhrase("Verse");
    load(f, [verse, withPhrase("Chorus", 3)]);
    await settle();

    f.h.current.scenes.onClear();
    await settle();
    const cleared = slot(f, 0);
    f.h.current.scenes.onDelete();
    await settle();
    expect(f.h.current.scenes.undoLabel).toBe("delete");
    expect(f.h.current.scenes.selected).toBe(1);
    expect(slot(f, 0)).toBeNull();

    f.h.current.scenes.onUndo();
    await settle();
    // Undo brings back the cleared Scene (what the delete removed), not the Verse the Clear removed.
    expect(slot(f, 0)).toEqual(cleared);
    expect(slot(f, 0)).not.toEqual(verse);
    expect(f.h.current.scenes.canUndo).toBe(false);

    // Nothing more to undo.
    const before = [...f.h.current.project.scenes];
    f.h.current.scenes.onUndo();
    expect(f.h.current.project.scenes).toEqual(before);
  });

  it("Duplicate with all 8 slots full returns 'full' and changes nothing until a slot is picked", async () => {
    const f = mount();
    const all = Array.from({ length: SCENE_SLOTS }, (_, i) => withPhrase(`S${i}`, i + 1));
    load(f, all);
    await settle();
    const before = structuredClone(f.h.current.project.scenes);
    say.mockClear();

    expect(f.h.current.scenes.onDuplicate()).toBe("full");
    expect(f.h.current.project.scenes).toEqual(before);
    expect(f.h.current.scenes.canUndo).toBe(false);

    f.h.current.scenes.onDuplicateInto(3);
    await settle();
    expect(slot(f, 3)).toEqual(before[0]);
    expect(slot(f, 3)).not.toBe(slot(f, 0));
    expect(f.h.current.project.scenes.filter((_, i) => i !== 3)).toEqual(before.filter((_, i) => i !== 3));
    expect(f.h.current.scenes.undoLabel).toBe("duplicate");
    expect(said()).toContain("Scene A copied over scene D. Undo is available.");

    f.h.current.scenes.onUndo();
    expect(slot(f, 3)).toEqual(before[3]);
    expect(f.h.current.scenes.canUndo).toBe(false);
  });

  it("Duplicate copies into the first empty slot when there is one, and picking the same slot is refused", async () => {
    const f = mount();
    load(f, [withPhrase("Verse"), withPhrase("Chorus", 3)]);
    await settle();
    say.mockClear();

    expect(f.h.current.scenes.onDuplicate()).toBe("done");
    expect(slot(f, 2)).toEqual(slot(f, 0));
    expect(said()).toContain("Scene A, Verse copied into scene C.");

    const before = structuredClone(f.h.current.project.scenes);
    f.h.current.scenes.onDuplicateInto(0);
    expect(f.h.current.project.scenes).toEqual(before);
    expect(said()).toContain("Choose a different scene to copy over.");
  });

  it("Delete of the only scene clears it", async () => {
    const f = mount();
    load(f, [withPhrase("Verse")]);
    await settle();

    f.h.current.scenes.onDelete();
    await settle();
    const only = slot(f, 0) as Scene;
    expect(only).not.toBeNull();
    expect(only.name).toBe("Verse");
    expect(isEmptyScene(only)).toBe(true);
    expect(f.h.current.scenes.selected).toBe(0);
    expect(f.h.current.scenes.undoLabel).toBe("clear");
    expect(said()).toContain("Scene A, Verse cleared. Undo is available.");
  });

  it("Delete with another scene empties the slot, moves to that scene, and Undo brings it back", async () => {
    const f = mount();
    const verse = withPhrase("Verse");
    load(f, [verse, withPhrase("Chorus", 3)]);
    await settle();

    f.h.current.scenes.onDelete();
    await settle();
    expect(slot(f, 0)).toBeNull();
    expect(f.h.current.scenes.selected).toBe(1);
    expect(said()).toContain("Scene A, Verse deleted. Scene B, Chorus is on the table. Undo is available.");

    f.h.current.scenes.onUndo();
    expect(slot(f, 0)).toEqual(verse);
    expect(said()).toContain("Undid delete of scene A.");
  });

  it("announces Select and Rename", async () => {
    const f = mount();
    load(f, [withPhrase("Verse")]);
    await settle();

    f.h.current.scenes.onSelect(1);
    await settle();
    expect(f.h.current.scenes.selected).toBe(1);
    expect(said()).toContain("Scene B.");

    expect(f.h.current.scenes.onRename("Bridge")).toEqual({ ok: true });
    expect(slot(f, 1)?.name).toBe("Bridge");
    expect(said()).toContain("Scene B renamed to Bridge.");

    expect(f.h.current.scenes.onRename("x".repeat(25))).toEqual({ ok: false, reason: "too-long" });
    expect(slot(f, 1)?.name).toBe("Bridge");
  });
});

describe("Ends announcements (song-endings R12.8)", () => {
  beforeEach(() => {
    say.mockClear();
  });

  it("setEnding announces the Ending in the Live_Region, once, and stores it", async () => {
    const f = mount();
    f.h.current.scenes.setEnding({ kind: "hold", beats: 2, end: "cymbal" });
    await settle();
    expect(said()).toEqual(["Ending: Hold, 2 beats"]);
    expect(f.h.current.project.ending).toEqual({ kind: "hold", beats: 2, end: "cymbal" });
  });

  it("setIntro announces the Intro in the Live_Region, once, and stores it", async () => {
    const f = mount();
    f.h.current.scenes.setIntro({ kind: "count-in", bars: 2, sound: "woodblock" });
    await settle();
    expect(said()).toEqual(["Intro: Count-in, 2 bars, woodblock"]);
    expect(f.h.current.project.intro).toEqual({ kind: "count-in", bars: 2, sound: "woodblock" });
  });

  it("choosing None announces None for each", async () => {
    const f = mount();
    f.h.current.scenes.setIntro({ kind: "none" });
    f.h.current.scenes.setEnding({ kind: "none" });
    await settle();
    expect(said()).toHaveLength(2);
    expect(said()[0]).toMatch(/^Intro: /);
    expect(said()[1]).toMatch(/^Ending: /);
  });
});