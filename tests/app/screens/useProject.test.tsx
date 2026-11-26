// useProject: autosave, flush on unmount, failed saves, set-aside notice and restore.
// The node project has no DOM, so a small renderer here runs the hook with real state and effects.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary";
import type { Patch } from "../../../src/app/audio/patchSchema";
import type { SynthPart } from "../../../src/app/audio/rollNotes";
import { DEFAULT_MIX } from "../../../src/app/audio/deskModel";
import { emptyBank } from "../../../src/app/audio/padBank";
import { PROJECT_FORMAT } from "../../../src/app/audio/projectSchema";
import { emptyScene } from "../../../src/app/audio/sceneModel";
import { DEFAULT_ENDS } from "../../../src/app/audio/songEnds";
import { importProjectFile } from "../../../src/app/lib/projectFile";
import { songKey } from "../../../src/app/lib/shelfStore";
import type { SceneSlot } from "../../../src/app/audio/sceneModel";
import { createStore, PATCHES_KEY, projectKey, setAsideKey } from "../../../src/app/lib/store";
import type { StorageLike } from "../../../src/app/lib/store";
import { renderHook } from "../renderHook";
import type { Rendered } from "../renderHook";
import { useProject } from "../../../src/app/screens/SeanceTable/useProject";
import type { UseProject } from "../../../src/app/screens/SeanceTable/useProject";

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
const projectWrites = (s: FakeStorage): number => s.writes.filter((k) => k === projectKey(REC)).length;

function patch(name: string): Patch {
  return { name, engine: "theremin", params: { vibratoRateHz: 5.5, vibratoDepthCents: 35, portamentoMs: 180, tuneToRecord: 1 }, schemaVersion: 1 };
}
function part(patchId: string): SynthPart {
  return { patchId, volume: 80, mute: false, snapMode: "chromatic", bars: 1, notes: [] };
}

function mountHook(storage: FakeStorage): Rendered<UseProject> {
  const store = createStore(storage);
  return renderHook(() => useProject({ recordId: REC, store }));
}

describe("useProject", () => {
  let storage: FakeStorage;

  beforeEach(() => {
    vi.useFakeTimers();
    storage = new FakeStorage();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts with a fresh Project and does not save before a change", () => {
    const h = mountHook(storage);
    expect(h.current.scenes[0]).toEqual(emptyScene("A"));
    expect(h.current.tempo).toBe(90);
    expect(h.current.setAsideNotice).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(projectWrites(storage)).toBe(0);
  });

  it("saves once, 500 ms after a change", () => {
    const h = mountHook(storage);
    h.current.setTempo(120);
    vi.advanceTimersByTime(499);
    expect(projectWrites(storage)).toBe(0);
    vi.advanceTimersByTime(1);
    expect(projectWrites(storage)).toBe(1);
    expect(JSON.parse(storage.data.get(projectKey(REC)) as string).tempo).toBe(120);
    vi.advanceTimersByTime(5000);
    expect(projectWrites(storage)).toBe(1);
  });

  it("saves once for many quick changes, with the last value", () => {
    const h = mountHook(storage);
    for (const t of [100, 110, 120, 130]) {
      h.current.setTempo(t);
      vi.advanceTimersByTime(200);
    }
    expect(projectWrites(storage)).toBe(0);
    vi.advanceTimersByTime(300);
    expect(projectWrites(storage)).toBe(1);
    expect(JSON.parse(storage.data.get(projectKey(REC)) as string).tempo).toBe(130);
  });

  it("saves at once on unmount, and not again afterwards", () => {
    const h = mountHook(storage);
    h.current.setTempo(140);
    expect(projectWrites(storage)).toBe(0);
    h.unmount();
    expect(projectWrites(storage)).toBe(1);
    vi.advanceTimersByTime(5000);
    expect(projectWrites(storage)).toBe(1);
  });

  it("does not save on unmount when nothing changed", () => {
    const h = mountHook(storage);
    h.unmount();
    expect(projectWrites(storage)).toBe(0);
  });

  it("sets saveFailed when storage refuses, keeps working in memory, and clears it on the next good save", () => {
    const h = mountHook(storage);
    storage.failWrites = true;
    h.current.setTempo(110);
    vi.advanceTimersByTime(500);
    expect(h.current.saveFailed).toBe(true);
    expect(h.current.tempo).toBe(110);
    h.current.setTempo(115);
    expect(h.current.tempo).toBe(115);
    storage.failWrites = false;
    vi.advanceTimersByTime(500);
    expect(h.current.saveFailed).toBe(false);
    expect(JSON.parse(storage.data.get(projectKey(REC)) as string).tempo).toBe(115);
  });

  it("starts fresh with the notice when the saved Project is unreadable", () => {
    storage.data.set(projectKey(REC), "{ not a project");
    const h = mountHook(storage);
    expect(h.current.setAsideNotice).toBe(true);
    expect(h.current.scenes[0]).toEqual(emptyScene("A"));
    expect(h.current.song).toEqual([]);
    expect(storage.data.get(setAsideKey(REC))).toBe("{ not a project");
  });

  it("restores Scenes, Song, tempo and Patches from a saved Project", () => {
    const first = mountHook(storage);
    first.current.setUserLibrary([{ id: "user-1", patch: patch("Moan"), factory: false } satisfies LibraryEntry]);
    const scenes: SceneSlot[] = [...first.current.scenes];
    scenes[0] = { ...emptyScene("Verse"), parts: [part("user-1")] };
    first.current.setScenes(scenes);
    first.current.setSong([{ sceneIndex: 0, bars: 4 }]);
    first.current.setTempo(104);
    first.unmount();

    // The Patch library is a separate key; lose it to prove the embedded copy brings the Patch back.
    storage.data.delete(PATCHES_KEY);
    const again = mountHook(storage);
    expect(again.current.tempo).toBe(104);
    expect(again.current.song).toEqual([{ sceneIndex: 0, bars: 4 }]);
    expect(again.current.scenes[0]?.name).toBe("Verse");
    expect(again.current.scenes[0]?.parts[0]?.patchId).toBe("user-1");
    expect(again.current.userLibrary.map((e) => e.patch.name)).toEqual(["Moan"]);
    expect(again.current.resolvePatch("user-1")?.name).toBe("Moan");
    // restoring added a Patch to the library, so the library is saved at load
    expect(storage.data.has(PATCHES_KEY)).toBe(true);
  });

  it("embeds only the Patches in use in the saved Project", () => {
    const h = mountHook(storage);
    h.current.setUserLibrary([
      { id: "user-1", patch: patch("Used"), factory: false },
      { id: "user-2", patch: patch("Unused"), factory: false },
    ]);
    const scenes: SceneSlot[] = [...h.current.scenes];
    scenes[0] = { ...emptyScene("A"), parts: [part("user-1")] };
    h.current.setScenes(scenes);
    vi.advanceTimersByTime(500);
    const saved = JSON.parse(storage.data.get(projectKey(REC)) as string) as { patches: Array<{ id: string }> };
    expect(saved.patches.map((p) => p.id)).toEqual(["user-1"]);
  });
});

describe("useProject: the Ends of the Active_Song (song-endings R12)", () => {
  let storage: FakeStorage;

  beforeEach(() => {
    vi.useFakeTimers();
    storage = new FakeStorage();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A Project file as a version 4 build wrote it: no `intro`, no `ending`. */
  const v4Text = (tempo: number): string =>
    JSON.stringify({
      format: PROJECT_FORMAT,
      schemaVersion: 4,
      recordId: REC,
      tempo,
      banks: [emptyBank("b1", "Bank A")],
      scenes: [emptyScene("Verse"), null, null, null, null, null, null, null],
      song: [{ sceneIndex: 0, bars: 4 }],
      patches: [],
      guests: [],
      mix: DEFAULT_MIX,
    });

  it("starts a fresh Project with Default_Ends", () => {
    const h = mountHook(storage);
    expect(h.current.intro).toEqual(DEFAULT_ENDS.intro);
    expect(h.current.ending).toEqual(DEFAULT_ENDS.ending);
  });

  it("a Shelf_Song stored before this spec loads with Default_Ends and every other field as stored", () => {
    storage.data.set(songKey(REC, "s2"), v4Text(112));
    const store = createStore(storage);
    const h = renderHook(() => useProject({ recordId: REC, store, songId: "s2" }));
    expect(h.current.intro).toEqual(DEFAULT_ENDS.intro);
    expect(h.current.ending).toEqual(DEFAULT_ENDS.ending);
    expect(h.current.tempo).toBe(112);
    expect(h.current.song).toEqual([{ sceneIndex: 0, bars: 4 }]);
    expect(h.current.scenes[0]?.name).toBe("Verse");
    expect(h.current.setAsideNotice).toBe(false);
  });

  it("a single-Project file stored before this spec loads with Default_Ends", () => {
    storage.data.set(projectKey(REC), v4Text(101));
    const h = mountHook(storage);
    expect(h.current.intro).toEqual(DEFAULT_ENDS.intro);
    expect(h.current.ending).toEqual(DEFAULT_ENDS.ending);
    expect(h.current.tempo).toBe(101);
  });

  it("setting the Ends is a change: it saves once after 500 ms and reloads equal", () => {
    const intro = { kind: "count-in", bars: 2, sound: "woodblock" } as const;
    const ending = { kind: "hold-ritardando", beats: 3, end: "roll", bars: 2, endPercent: 80 } as const;
    const h = mountHook(storage);
    h.current.setIntro(intro);
    h.current.setEnding(ending);
    vi.advanceTimersByTime(499);
    expect(projectWrites(storage)).toBe(0);
    vi.advanceTimersByTime(1);
    expect(projectWrites(storage)).toBe(1);
    const saved = JSON.parse(storage.data.get(projectKey(REC)) as string) as Record<string, unknown>;
    expect(saved["schemaVersion"]).toBe(5);
    expect(saved["intro"]).toEqual(intro);
    expect(saved["ending"]).toEqual(ending);

    const again = mountHook(storage);
    expect(again.current.intro).toEqual(intro);
    expect(again.current.ending).toEqual(ending);
  });

  it("a refused import applies nothing: the Active_Song keeps its Ends", () => {
    const intro = { kind: "pickup", beats: 2 } as const;
    const ending = { kind: "fade", bars: 4 } as const;
    const h = mountHook(storage);
    h.current.setIntro(intro);
    h.current.setEnding(ending);
    const text = JSON.stringify({
      ...JSON.parse(v4Text(100)),
      schemaVersion: 5,
      intro: { kind: "count-in", bars: 3, sound: "sticks" },
      ending: DEFAULT_ENDS.ending,
    });
    const out = importProjectFile(text, REC, true);
    expect(out).toMatchObject({ ok: false, reason: "field-out-of-range" });
    expect("project" in out).toBe(false);
    expect(h.current.intro).toEqual(intro);
    expect(h.current.ending).toEqual(ending);
  });

  it("an accepted import replaces the Ends, and an import of a version 4 file resets them to Default_Ends", () => {
    const h = mountHook(storage);
    h.current.setEnding({ kind: "cold" });
    const out = importProjectFile(v4Text(100), REC, true);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    h.current.replaceProject(out);
    expect(h.current.intro).toEqual(DEFAULT_ENDS.intro);
    expect(h.current.ending).toEqual(DEFAULT_ENDS.ending);
  });
});