import { describe, expect, it } from "vitest";
import {
  MAX_NAME,
  MAX_PARTS,
  SCENE_SLOTS,
  addPart,
  clearScene,
  duplicateScene,
  emptyScene,
  firstEmptySlot,
  isEmptyScene,
  renameScene,
  sceneLengthBars,
  snapshotScene,
  validateScene,
} from "../../../src/app/audio/sceneModel.js";
import type { Scene } from "../../../src/app/audio/sceneModel.js";
import { togglePattern } from "../../../src/app/audio/grid.js";
import type { SynthPart } from "../../../src/app/audio/rollNotes.js";

function part(bars: 1 | 2 | 3 | 4 = 1): SynthPart {
  return {
    patchId: "sampler-candle-stub",
    volume: 80,
    mute: false,
    snapMode: "chromatic",
    bars,
    notes: [{ pitch: 60, step: 0, length: 1, velocity: 96 }],
  };
}

function busyScene(): Scene {
  const base = emptyScene("Verse");
  return {
    ...base,
    lanes: { voice: { mute: true, solo: false, locked: false } },
    phrase: { kind: "voice", start: 1, end: 2 },
    pattern: togglePattern(base.pattern, 0, 0),
    parts: [part()],
  };
}

describe("sceneModel", () => {
  it("has 8 slots", () => {
    expect(SCENE_SLOTS).toBe(8);
  });

  it("an empty scene is empty; any content makes it not empty", () => {
    expect(isEmptyScene(emptyScene("A"))).toBe(true);
    expect(isEmptyScene(busyScene())).toBe(false);
    const withPad = emptyScene("A");
    expect(isEmptyScene({ ...withPad, padSteps: withPad.padSteps.map((c, i) => (i === 3 ? { bank: "b1", pad: 1 } : c)) })).toBe(false);
  });

  it("snapshotScene deep-copies its inputs", () => {
    const s = busyScene();
    const snap = snapshotScene(s.name, s.lanes, s.phrase, s.pattern, s.padSteps, s.parts);
    expect(snap).toEqual(s);
    expect(snap.lanes["voice"]).not.toBe(s.lanes["voice"]);
    expect(snap.phrase).not.toBe(s.phrase);
    expect(snap.pattern[0]).not.toBe(s.pattern[0]);
    expect(snap.parts[0]!.notes[0]).not.toBe(s.parts[0]!.notes[0]);
  });

  it("duplicateScene copies and clearScene keeps only the name", () => {
    const s = busyScene();
    const d = duplicateScene(s);
    expect(d).toEqual(s);
    expect(d.parts[0]).not.toBe(s.parts[0]);
    const c = clearScene(s);
    expect(c.name).toBe("Verse");
    expect(isEmptyScene(c)).toBe(true);
  });

  it("renameScene trims and refuses empty or too-long names", () => {
    const s = emptyScene("A");
    expect(renameScene(s, "  Chorus ")).toEqual({ ok: true, scene: { ...s, name: "Chorus" } });
    expect(renameScene(s, "   ")).toEqual({ ok: false, reason: "empty" });
    expect(renameScene(s, "x".repeat(MAX_NAME))).toMatchObject({ ok: true });
    expect(renameScene(s, "x".repeat(MAX_NAME + 1))).toEqual({ ok: false, reason: "too-long" });
  });

  it("firstEmptySlot finds a null or empty scene, or -1 when full", () => {
    const full = Array.from({ length: SCENE_SLOTS }, () => busyScene());
    expect(firstEmptySlot(full)).toBe(-1);
    expect(firstEmptySlot([busyScene(), null, busyScene()])).toBe(1);
    expect(firstEmptySlot([busyScene(), emptyScene("x"), ...full.slice(2)])).toBe(1);
    expect(firstEmptySlot([])).toBe(0);
  });

  it("sceneLengthBars is the longest part, at least 1", () => {
    expect(sceneLengthBars(emptyScene("A"))).toBe(1);
    expect(sceneLengthBars({ ...emptyScene("A"), parts: [part(2), part(4), part(3)] })).toBe(4);
  });

  it("addPart refuses a fifth part", () => {
    let s = emptyScene("A");
    for (let i = 0; i < MAX_PARTS; i++) {
      const r = addPart(s, part());
      expect(r.ok).toBe(true);
      if (r.ok) s = r.scene;
    }
    expect(addPart(s, part())).toEqual({ ok: false, reason: "too-many-parts" });
  });

  it("validateScene accepts a good scene and returns an equal copy", () => {
    const s = busyScene();
    const v = validateScene(JSON.parse(JSON.stringify(s)));
    expect(v).toEqual(s);
  });

  it("validateScene refuses malformed scenes", () => {
    const good = JSON.parse(JSON.stringify(busyScene())) as Record<string, unknown>;
    const bad = (patch: Record<string, unknown>) => validateScene({ ...good, ...patch });
    expect(validateScene(null)).toBeNull();
    expect(validateScene([])).toBeNull();
    expect(bad({ name: "" })).toBeNull();
    expect(bad({ name: " pad" })).toBeNull();
    expect(bad({ name: "x".repeat(MAX_NAME + 1) })).toBeNull();
    expect(bad({ lanes: { voice: { mute: 1, solo: false, locked: false } } })).toBeNull();
    expect(bad({ phrase: { kind: "voice", start: 2, end: 2 } })).toBeNull();
    expect(bad({ pattern: [[true]] })).toBeNull();
    expect(bad({ padSteps: Array.from({ length: 16 }, () => 9) })).toBeNull();
    expect(bad({ padSteps: [null] })).toBeNull();
    expect(bad({ parts: Array.from({ length: MAX_PARTS + 1 }, () => part()) })).toBeNull();
    expect(bad({ parts: [{ patchId: "" }] })).toBeNull();
  });
});
