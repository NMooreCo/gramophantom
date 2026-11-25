// Synth parts wiring: useSynthDesk over a real useProject (memory store) and a real useScenes with a fake table
// that records every setSynthParts call.
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPattern } from "../../../src/app/audio/grid";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets";
import { deletePatch, savePatch } from "../../../src/app/audio/patchLibrary";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary";
import type { Patch } from "../../../src/app/audio/patchSchema";
import type { SynthPart } from "../../../src/app/audio/rollNotes";
import { emptyScene, SCENE_SLOTS } from "../../../src/app/audio/sceneModel";
import type { SceneSlot } from "../../../src/app/audio/sceneModel";
import { createStore } from "../../../src/app/lib/store";
import type { Store, StorageLike } from "../../../src/app/lib/store";
import { useProject } from "../../../src/app/screens/SeanceTable/useProject";
import type { UseProject } from "../../../src/app/screens/SeanceTable/useProject";
import { useScenes } from "../../../src/app/screens/SeanceTable/useScenes";
import type { UseScenes } from "../../../src/app/screens/SeanceTable/useScenes";
import { useSynthDesk } from "../../../src/app/screens/SeanceTable/useSynthDesk";
import type { SynthDesk } from "../../../src/app/screens/SeanceTable/useSynthDesk";
import type { UsePhrase } from "../../../src/app/screens/SeanceTable/usePhrase";
import type { UseTable } from "../../../src/app/screens/SeanceTable/useTable";
import { renderHook } from "../renderHook";
import type { Rendered } from "../renderHook";

vi.mock("../../../src/app/components/Announcer", () => ({ say: vi.fn() }));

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
  desk: SynthDesk;
}

interface SynthCall {
  parts: readonly SynthPart[];
  resolve: (id: string) => Patch | null;
}

interface Fixture {
  h: Rendered<Wired>;
  synthCalls: SynthCall[];
  partIndex: { set: (i: number) => void };
}

const CANDLE = "sampler-candle-stub";
const DUST = "sampler-dust-on-the-needle";

const part = (patchId: string, extra: Partial<SynthPart> = {}): SynthPart => ({
  patchId,
  volume: 80,
  mute: false,
  snapMode: "chromatic",
  bars: 1,
  notes: [],
  ...extra,
});

function mount(store: Store = createStore(new MemoryStorage())): Fixture {
  const synthCalls: SynthCall[] = [];
  const partIndex: Fixture["partIndex"] = { set: () => undefined };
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
    status: "ready",
    state,
    getBuffers: () => new Map([["voice", { duration: 10 }]]),
    sceneTable: {
      getState: () => state,
      onNextBoundary: () => () => undefined,
      setMix: noop,
      lockTrack: async () => undefined,
      unlockTrack: async () => undefined,
      setPhrase: async () => "ok",
      setPattern: noop,
      setPadSteps: noop,
      setSynthParts: (parts: readonly SynthPart[], resolve: (id: string) => Patch | null) => {
        synthCalls.push({ parts, resolve });
      },
      resetSynthSequence: noop,
    },
    setSynthParts: (parts: readonly SynthPart[], resolve: (id: string) => Patch | null) => {
      synthCalls.push({ parts, resolve });
    },
    setPadSteps: noop,
  } as unknown as UseTable;
  const phrase = { adopt: vi.fn() } as unknown as UsePhrase;
  const h = renderHook<Wired>(() => {
    const project = useProject({ recordId: "rec-1", store });
    const scenes = useScenes({ table, phrase, project, laneKinds: ["voice"], withheldKinds: [] });
    const [index, setIndex] = useState(0);
    partIndex.set = setIndex;
    const desk = useSynthDesk({
      scenes,
      project,
      hasKey: false,
      partIndex: index,
      setSelectedPart: () => undefined,
    });
    return { project, scenes, desk };
  });
  return { h, synthCalls, partIndex };
}

const userPatch = (name: string): Patch => {
  const base = FACTORY_PRESETS.find((f) => f.id === CANDLE)!.patch;
  return { ...base, name, params: { ...base.params } };
};

function saved(entries: readonly LibraryEntry[], name: string): { entries: LibraryEntry[]; id: string } {
  const r = savePatch(entries, userPatch(name));
  if (!r.ok) throw new Error("save refused");
  return { entries: r.entries, id: r.id };
}

const ids = (f: Fixture): string[] => f.h.current.scenes.parts.map((p) => p.patchId);

describe("synth wiring", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a patch chosen for one part leaves the others unchanged", async () => {
    const f = mount();
    f.h.current.scenes.setParts([part(CANDLE), part(CANDLE, { volume: 50 }), part(DUST, { mute: true })]);
    await settle();
    const before = structuredClone(f.h.current.scenes.parts);
    const { entries, id } = saved([], "Mine");

    f.partIndex.set(1);
    f.h.current.desk.onLibraryChange(entries, id);
    await settle();

    const after = f.h.current.scenes.parts;
    expect(after.map((p) => p.patchId)).toEqual([CANDLE, id, DUST]);
    expect(after[0]).toEqual(before[0]);
    expect(after[2]).toEqual(before[2]);
    expect({ ...after[1], patchId: CANDLE }).toEqual(before[1]);
    const last = f.synthCalls[f.synthCalls.length - 1]!;
    expect(last.parts.map((p) => p.patchId)).toEqual([CANDLE, id, DUST]);
    expect(last.resolve(id)?.name).toBe("Mine");
  });

  it("switching scenes switches parts", async () => {
    const f = mount();
    const a = { ...emptyScene("A"), parts: [part(CANDLE)] };
    const b = { ...emptyScene("B"), parts: [part(DUST), part(DUST, { volume: 20 })] };
    const slots: SceneSlot[] = [a, b];
    while (slots.length < SCENE_SLOTS) slots.push(null);
    f.h.current.project.setScenes(slots);
    await settle();
    expect(ids(f)).toEqual([CANDLE]);
    f.synthCalls.length = 0;

    f.h.current.scenes.onSelect(1);
    await settle();
    expect(ids(f)).toEqual([DUST, DUST]);
    expect(f.synthCalls).toHaveLength(1);
    expect(f.synthCalls[0]!.parts.map((p) => p.patchId)).toEqual([DUST, DUST]);

    f.h.current.scenes.onSelect(0);
    await settle();
    expect(ids(f)).toEqual([CANDLE]);
    expect(f.synthCalls[f.synthCalls.length - 1]!.parts.map((p) => p.patchId)).toEqual([CANDLE]);
  });

  it("editing a factory preset makes a user patch and repoints only that part", async () => {
    const f = mount();
    f.h.current.scenes.setParts([part(CANDLE), part(CANDLE)]);
    await settle();
    const preset = FACTORY_PRESETS.find((p) => p.id === CANDLE)!.patch;
    const params = { ...preset.params, cutoffHz: 3000 };

    f.h.current.desk.onChangeParams(1, params);
    await settle();

    const userLib = f.h.current.project.userLibrary;
    expect(userLib).toHaveLength(1);
    const created = userLib[0]!;
    expect(created.factory).toBeFalsy();
    expect(ids(f)).toEqual([CANDLE, created.id]);
    // The preset itself is untouched.
    expect(f.h.current.project.library.find((e) => e.id === CANDLE)?.patch).toEqual(preset);
    expect(f.synthCalls[f.synthCalls.length - 1]!.resolve(created.id)?.name).toBe(created.patch.name);
  });

  it("deleting a used patch keeps the part playable from the project's embedded copy", async () => {
    const storage = new MemoryStorage();
    const store = createStore(storage);
    const first = mount(store);
    const { entries, id } = saved([], "Mine");
    first.h.current.desk.onLibraryChange(entries, id);
    first.h.current.scenes.setParts([part(id)], (pid) => entries.find((e) => e.id === pid)?.patch ?? null);
    await settle();
    expect(first.h.current.project.resolvePatch(id)?.name).toBe("Mine");

    // The user then deletes the patch from the library.
    const del = deletePatch(entries, id);
    expect(del.ok).toBe(true);
    first.h.current.project.setUserLibrary(del.ok ? del.entries : entries);
    await settle();
    expect(first.h.current.project.resolvePatch(id)?.name).toBe("Mine");
    expect(first.h.current.project.currentProject().patches.map((p) => p.id)).toEqual([id]);

    // Saved, library emptied, reopened: the embedded copy comes back and the part still resolves.
    first.h.unmount();
    store.savePatchLibrary([]);
    const second = mount(store);
    await settle();
    expect(second.h.current.scenes.parts.map((p) => p.patchId)).toHaveLength(1);
    const pid = second.h.current.scenes.parts[0]!.patchId;
    expect(second.h.current.project.resolvePatch(pid)?.name).toBe("Mine");
  });

  it("a project with no parts makes no setSynthParts call on load", async () => {
    const f = mount();
    await settle();
    expect(f.h.current.scenes.parts).toEqual([]);
    expect(f.synthCalls).toHaveLength(0);

    // Adding then removing a part returns to an empty list.
    f.h.current.desk.onAddPart();
    await settle();
    expect(f.h.current.scenes.parts).toHaveLength(1);
    f.h.current.desk.onRemovePart(0);
    await settle();
    expect(f.h.current.scenes.parts).toEqual([]);
  });
});
