// Scene applier against a fake table. Requirements 2.3, 2.4, 2.6, 2.7.
import { describe, expect, it } from "vitest";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { Scene } from "../../../src/app/audio/sceneModel.js";
import {
  createSceneApplier,
  PHRASE_OUT_OF_RANGE,
} from "../../../src/app/engine/sceneApplier.js";
import type { SceneTable } from "../../../src/app/engine/sceneApplier.js";

interface FakeTrack {
  kind: string;
  locked: boolean;
}

function makeTable(opts: { playing: boolean; tracks: FakeTrack[] }) {
  const calls: string[] = [];
  const mixes: unknown[] = [];
  const phrases: unknown[] = [];
  const boundary = { cbs: new Set<(t: number) => void>(), unsubscribed: 0 };
  const state = { playing: opts.playing, tracks: opts.tracks };
  const table = {
    getState: () => state,
    onNextBoundary: (cb: (t: number) => void) => {
      boundary.cbs.add(cb);
      return () => {
        boundary.unsubscribed++;
        boundary.cbs.delete(cb);
      };
    },
    setMix: (m: unknown) => {
      calls.push("setMix");
      mixes.push(m);
    },
    lockTrack: async (k: string) => {
      calls.push(`lock:${k}`);
    },
    unlockTrack: async (k: string) => {
      calls.push(`unlock:${k}`);
    },
    setPhrase: async (p: unknown) => {
      calls.push("setPhrase");
      phrases.push(p);
    },
    setPattern: () => calls.push("setPattern"),
    setPadSteps: () => calls.push("setPadSteps"),
    setSynthParts: () => calls.push("setSynthParts"),
    resetSynthSequence: () => calls.push("resetSynthSequence"),
  };
  const fire = () => {
    for (const cb of [...boundary.cbs]) cb(0);
  };
  return { table: table as unknown as SceneTable, state, calls, mixes, phrases, boundary, fire };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function setup(
  opts: {
    playing?: boolean;
    laneKinds?: string[];
    withheldKinds?: string[];
    tracks?: FakeTrack[];
    durations?: Record<string, number>;
  } = {},
) {
  const laneKinds = opts.laneKinds ?? ["voice", "band", "original"];
  const fake = makeTable({
    playing: opts.playing ?? false,
    tracks: opts.tracks ?? laneKinds.map((kind) => ({ kind, locked: false })),
  });
  const announced: string[] = [];
  const applier = createSceneApplier({
    table: fake.table,
    laneKinds,
    withheldKinds: opts.withheldKinds ?? [],
    resolvePatch: () => null,
    getDuration: (k) => opts.durations?.[k] ?? 10,
    announce: (m) => announced.push(m),
  });
  return { ...fake, applier, announced };
}

function scene(patch: Partial<Scene> = {}): Scene {
  return { ...emptyScene("A"), ...patch };
}

describe("createSceneApplier", () => {
  it("applies at once when stopped", async () => {
    const s = setup();
    s.applier.apply(scene(), 2);
    await flush();
    expect(s.calls).toContain("setMix");
    expect(s.applier.pending()).toBeNull();
    expect(s.boundary.cbs.size).toBe(0);
  });

  it("when playing marks pending, applies at the boundary, then unsubscribes", async () => {
    const s = setup({ playing: true });
    let notified = 0;
    s.applier.subscribe(() => notified++);
    s.applier.apply(scene(), 3);
    await flush();
    expect(s.applier.pending()).toBe(3);
    expect(s.calls).toEqual([]);
    expect(notified).toBe(1);
    s.fire();
    await flush();
    expect(s.applier.pending()).toBeNull();
    expect(s.calls).toContain("setMix");
    expect(s.boundary.unsubscribed).toBe(1);
    expect(s.boundary.cbs.size).toBe(0);
    expect(notified).toBe(2);
  });

  it("a newer apply replaces a pending one", async () => {
    const s = setup({ playing: true });
    s.applier.apply(scene({ name: "first" }), 1);
    s.applier.apply(scene({ name: "second" }), 4);
    expect(s.applier.pending()).toBe(4);
    expect(s.boundary.unsubscribed).toBe(1);
    expect(s.boundary.cbs.size).toBe(1);
    s.fire();
    await flush();
    expect(s.calls.filter((c) => c === "setMix")).toHaveLength(1);
  });

  it("ignores a lane the record lacks", async () => {
    const s = setup({ laneKinds: ["voice"] });
    s.applier.apply(
      scene({
        lanes: {
          voice: { mute: false, solo: true, locked: false },
          tuba: { mute: true, solo: false, locked: true },
        },
      }),
      0,
    );
    await flush();
    expect(s.mixes[0]).toEqual({ solo: ["voice"], mute: [] });
    expect(s.calls.some((c) => c.includes("tuba"))).toBe(false);
  });

  it("leaves a withheld lane untouched", async () => {
    const s = setup({ laneKinds: ["voice", "band"], withheldKinds: ["band"] });
    s.applier.apply(
      scene({
        lanes: {
          voice: { mute: false, solo: false, locked: false },
          band: { mute: true, solo: true, locked: true },
        },
      }),
      0,
    );
    await flush();
    expect(s.mixes[0]).toEqual({ solo: [], mute: [] });
    expect(s.calls).not.toContain("lock:band");
  });

  it("keeps original muted when the scene has no state for it", async () => {
    const s = setup();
    s.applier.apply(scene({ lanes: { voice: { mute: false, solo: false, locked: false } } }), 0);
    await flush();
    expect(s.mixes[0]).toEqual({ solo: [], mute: ["original"] });
  });

  it("changes only locks that differ", async () => {
    const s = setup({
      tracks: [
        { kind: "voice", locked: false },
        { kind: "band", locked: true },
        { kind: "original", locked: true },
      ],
    });
    s.applier.apply(
      scene({
        lanes: {
          voice: { mute: false, solo: false, locked: true },
          band: { mute: false, solo: false, locked: true },
          original: { mute: true, solo: false, locked: false },
        },
      }),
      0,
    );
    await flush();
    expect(s.calls.filter((c) => /lock:/.test(c))).toEqual(["lock:voice", "unlock:original"]);
  });

  it("keeps the current phrase and announces when the phrase is out of range", async () => {
    const s = setup({ durations: { voice: 5 } });
    s.applier.apply(scene({ phrase: { kind: "voice", start: 4, end: 9 } }), 0);
    await flush();
    expect(s.announced).toEqual([PHRASE_OUT_OF_RANGE]);
    expect(PHRASE_OUT_OF_RANGE).toBe("Scene's phrase was out of range");
    expect(s.calls).not.toContain("setPhrase");
  });

  it("sets an in-range phrase and clears on null", async () => {
    const s = setup();
    s.applier.apply(scene({ phrase: { kind: "voice", start: 1, end: 5 } }), 0);
    await flush();
    s.applier.apply(scene({ phrase: null }), 0);
    await flush();
    expect(s.phrases).toEqual([{ kind: "voice", start: 1, end: 5 }, null]);
    expect(s.announced).toEqual([]);
  });

  it("applies in order: mix, locks, phrase, pattern, pad steps, synth parts, sequence reset", async () => {
    const s = setup();
    s.applier.apply(
      scene({
        lanes: { voice: { mute: false, solo: false, locked: true } },
        phrase: { kind: "voice", start: 1, end: 5 },
      }),
      0,
    );
    await flush();
    expect(s.calls).toEqual([
      "setMix",
      "lock:voice",
      "setPhrase",
      "setPattern",
      "setPadSteps",
      "setSynthParts",
      "resetSynthSequence",
    ]);
  });

  it("does nothing after dispose", async () => {
    const s = setup();
    s.applier.dispose();
    s.applier.apply(scene(), 0);
    await flush();
    expect(s.calls).toEqual([]);
  });
});
