// R14.6: each of these events is announced once, within 1 second, in the Live_Region.
// Every owner's announcements go through the one `say` of the Announcer module, replaced here by a spy,
// so a duplicate (a component and its owner both speaking) shows up as a count above 1.
import { DEFAULT_MIX } from "../../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../../src/app/audio/songEnds.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyPattern } from "../../../src/app/audio/grid";
import { emptyPadStepRow } from "../../../src/app/audio/padStepRow";
import type { PadStepRow } from "../../../src/app/audio/padStepRow";
import { emptyScene, SCENE_SLOTS } from "../../../src/app/audio/sceneModel";
import type { SceneSlot } from "../../../src/app/audio/sceneModel";
import type { Song } from "../../../src/app/audio/songTimeline";
import { createRecorder } from "../../../src/app/engine/recorder";
import { serializeProject, PROJECT_FORMAT } from "../../../src/app/audio/projectSchema";
import type { ProjectFile } from "../../../src/app/audio/projectSchema";
import { createStore } from "../../../src/app/lib/store";
import type { StorageLike } from "../../../src/app/lib/store";
import { bounceReducer, initialBounceState } from "../../../src/app/screens/SeanceTable/BounceDialog";
import type { BounceState } from "../../../src/app/screens/SeanceTable/BounceDialog";
import { DanceCard } from "../../../src/app/screens/SeanceTable/DanceCard";
import { ProjectFileBar } from "../../../src/app/screens/SeanceTable/ProjectFileBar";
import { SAVE_FAILED_MESSAGE, useProject } from "../../../src/app/screens/SeanceTable/useProject";
import type { UseProject } from "../../../src/app/screens/SeanceTable/useProject";
import { useScenes } from "../../../src/app/screens/SeanceTable/useScenes";
import type { UseScenes } from "../../../src/app/screens/SeanceTable/useScenes";
import type { UsePhrase } from "../../../src/app/screens/SeanceTable/usePhrase";
import type { UseTable } from "../../../src/app/screens/SeanceTable/useTable";
import type { SongPlayerState } from "../../../src/app/engine/songPlayer";
import { renderHook } from "../renderHook";
import { button, click, findAll, mount } from "./hookHarness";

const { say } = vi.hoisted(() => ({ say: vi.fn() }));
vi.mock("../../../src/app/components/Announcer", () => ({ say }));

const WITHIN_MS = 1000;

/** Runs `act`, lets up to 1 s pass, and returns every message spoken in that time. */
async function spoken(act: () => void | Promise<void>): Promise<string[]> {
  say.mockClear();
  await act();
  await vi.advanceTimersByTimeAsync(WITHIN_MS);
  return say.mock.calls.map((c) => String(c[0]));
}

beforeEach(() => {
  vi.useFakeTimers();
  say.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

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

class FullStorage extends MemoryStorage {
  override setItem(): void {
    throw new Error("quota");
  }
}

describe("Scene change", () => {
  it("is announced once", async () => {
    const state = {
      playing: false,
      tempo: 90,
      mix: { solo: [], mute: [] },
      tracks: [],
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
      getBuffers: () => new Map(),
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
    const store = createStore(new MemoryStorage());
    const h = renderHook<{ project: UseProject; scenes: UseScenes }>(() => {
      const project = useProject({ recordId: "rec-1", store });
      const scenes = useScenes({ table, phrase, project, laneKinds: [], withheldKinds: [] });
      return { project, scenes };
    });
    const heard = await spoken(() => h.current.scenes.onSelect(1));
    expect(heard).toEqual(["Scene B."]);
    h.unmount();
  });
});

describe("Recording and Take undone", () => {
  function recorder() {
    let row: PadStepRow = emptyPadStepRow();
    const playing = { value: true };
    const r = createRecorder({
      getState: () => ({ playing: playing.value }),
      beatPosition: () => 1,
      getRow: () => row,
      setRow: (next) => {
        row = next;
      },
      announce: say,
    });
    return r;
  }

  it("announces recording on once, recording off once, and a Take undone once", async () => {
    const r = recorder();
    expect(await spoken(() => void r.arm())).toEqual(["Recording"]);
    r.hit({ bank: "b1", pad: 0 });
    expect(await spoken(() => r.disarm())).toEqual(["Recording off"]);
    expect(await spoken(() => r.undoTake())).toEqual(["Take undone"]);
    // Nothing left to undo, and a second disarm: silence.
    expect(await spoken(() => r.undoTake())).toEqual([]);
    expect(await spoken(() => r.onStop())).toEqual([]);
  });

  it("stopping the table while armed announces recording off once", async () => {
    const r = recorder();
    r.arm();
    expect(await spoken(() => r.onStop())).toEqual(["Recording off"]);
  });
});

describe("Section moved", () => {
  it("is announced once by the Dance_Card, which calls the owner's change handler without speaking itself", async () => {
    const IDLE: SongPlayerState = { playing: false, sectionIndex: 0, barInSection: 0, loopSection: null, override: null };
    const used = (name: string): SceneSlot => ({
      ...emptyScene(name),
      lanes: { voice: { mute: true, solo: false, locked: false } },
    });
    const slots: SceneSlot[] = [used("Intro"), used("Verse"), ...Array.from({ length: SCENE_SLOTS - 2 }, () => null)];
    const song: Song = [
      { sceneIndex: 0, bars: 4 },
      { sceneIndex: 1, bars: 4 },
    ];
    const m = mount(DanceCard, {
      song,
      slots,
      selectedScene: 0,
      playerState: IDLE,
      onSongChange: () => undefined,
      onPlaySong: () => undefined,
      onPlayFrom: () => undefined,
      onStopSong: () => undefined,
      onLoopSection: () => undefined,
      announce: say,
    });
    const heard = await spoken(() => click(button(m.tree(), "Move down section 1, A")));
    expect(heard).toEqual(["Moved A to position 2 of 2"]);
  });
});

describe("Bounce", () => {
  /** Plays the dialog's own rule: each new announceSeq is spoken once. */
  function speaker() {
    let state: BounceState = initialBounceState;
    let last = state.announceSeq;
    return {
      send(action: Parameters<typeof bounceReducer>[1]): void {
        state = bounceReducer(state, action);
        if (state.announcement !== null && state.announceSeq !== last) {
          last = state.announceSeq;
          say(state.announcement);
        }
      },
    };
  }

  it("announces the start, each 25 percent milestone and the end, once each", async () => {
    const s = speaker();
    expect(await spoken(() => s.send({ type: "confirm", target: "song" }))).toEqual(["Bouncing the song. 0 percent."]);
    const heard = await spoken(() => {
      for (let p = 1; p <= 100; p++) s.send({ type: "progress", percent: p });
    });
    expect(heard).toEqual(["25 percent.", "50 percent.", "75 percent."]);
    const end = await spoken(() =>
      s.send({ type: "rendered", result: { ok: true, wav: new Uint8Array(1), seconds: 1, gainDb: 0 } }),
    );
    expect(end).toHaveLength(1);
    const done = await spoken(() => s.send({ type: "delivered", outcome: { kind: "done" } }));
    expect(done).toHaveLength(1);
  });

  it("announces a failure once", async () => {
    const s = speaker();
    s.send({ type: "confirm", target: "song" });
    expect(await spoken(() => s.send({ type: "threw" }))).toHaveLength(1);
    // A late event after the end says nothing more.
    expect(await spoken(() => s.send({ type: "threw" }))).toEqual([]);
  });
});

describe("Refused import", () => {
  it("is announced once by the Project file bar", async () => {
    const project: ProjectFile = {
      format: PROJECT_FORMAT,
      schemaVersion: 5,
      banks: [{ id: "b1", name: "Bank A", pads: Array.from({ length: 16 }, () => null) }],
      recordId: "rec-1",
      tempo: 100,
      scenes: Array.from({ length: 8 }, () => null),
      song: [],
      patches: [],
      guests: [],
      mix: DEFAULT_MIX,
      intro: DEFAULT_ENDS.intro,
      ending: DEFAULT_ENDS.ending,
    };
    const m = mount(ProjectFileBar, {
      project,
      projectName: "My song",
      openRecordId: "rec-1",
      hasContent: false,
      userEntries: [],
      saveFailed: false,
      onImport: () => undefined,
      announce: say,
      saveText: () => undefined,
    });
    const [input] = findAll(m.tree(), (t, p) => t === "input" && p["type"] === "file");
    const file = new File([serializeProject({ ...project, recordId: "other" })], "x.gramophantom.json");
    const heard = await spoken(() =>
      (input!.props["onChange"] as (e: unknown) => Promise<void>)({ currentTarget: { files: [file], value: "x" } }),
    );
    expect(heard).toHaveLength(1);
    expect(heard[0]).toContain("different record");
  });
});

describe("Save failure", () => {
  it("is announced once, when the save first fails, within 1 second", async () => {
    const h = renderHook<UseProject>(() => useProject({ recordId: "rec-1", store: createStore(new FullStorage()) }));
    expect(say).not.toHaveBeenCalled();
    expect(await spoken(() => h.current.setTempo(111))).toEqual([SAVE_FAILED_MESSAGE]);
    expect(h.current.saveFailed).toBe(true);
    // The next failed autosave is the same failure, not a new change.
    expect(await spoken(() => h.current.setTempo(112))).toEqual([]);
    h.unmount();
  });
});
