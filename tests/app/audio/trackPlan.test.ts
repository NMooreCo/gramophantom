// the-program R12.2, R12.7, R13.7: Track order and the Cell state truth table.
import { describe, expect, it } from "vitest";
import { emptyBank } from "../../../src/app/audio/padBank.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { Scene } from "../../../src/app/audio/sceneModel.js";
import { barPlan, cellState, setTrackMute, tracksOf } from "../../../src/app/audio/trackPlan.js";
import type { ProgramContext } from "../../../src/app/audio/trackPlan.js";
import { sectionBarPlan } from "../../../src/app/audio/songTimeline.js";

const scene: Scene = {
  ...emptyScene("Verse"),
  lanes: { voice: { mute: false, solo: false, locked: false }, band: { mute: true, solo: false, locked: false } },
  pattern: emptyScene("x").pattern.map((row, i) => row.map((_, s) => i === 0 && s === 0)),
  padSteps: emptyScene("x").padSteps.map((_, i) => (i === 0 ? { bank: "b1", pad: 0 } : null)),
  parts: [{ patchId: "p", volume: 80, mute: false, snapMode: "chromatic", bars: 1, notes: [{ pitch: 60, step: 0, length: 1, velocity: 90 }] }],
};
const ctx: ProgramContext = {
  scenes: [scene, null, null, null, null, null, null, null],
  banks: [emptyBank("b1", "Voice phrases"), emptyBank("b2", "Band hits")],
  lanes: [
    { kind: "voice", label: "voice", greyed: false },
    { kind: "band", label: "band", greyed: false },
    { kind: "instrument-tuba", label: "tuba", greyed: true },
  ],
  hasOriginal: true,
};

describe("tracksOf", () => {
  it("lists spirits, the original, the drums, each bank and each used part slot, in that order", () => {
    expect(tracksOf(ctx).map((r) => r.id)).toEqual(["lane:voice", "lane:band", "lane:instrument-tuba", "original", "drums", "bank:b1", "bank:b2", "part:0"]);
    expect(tracksOf(ctx).find((r) => r.id === "lane:instrument-tuba")?.greyed).toBe(true);
    expect(tracksOf(ctx).find((r) => r.id === "bank:b2")?.kindText).toBe("pad bank B");
  });
});

describe("cellState", () => {
  const sec = { sceneIndex: 0, bars: 4 };
  it("is on where the Scene plays the Track, empty where it does not, off where the Section mutes it", () => {
    const st = (id: Parameters<typeof cellState>[2], s = sec) => cellState(ctx, s, id);
    expect([st("lane:voice"), st("lane:band"), st("original"), st("drums"), st("bank:b1"), st("bank:b2"), st("part:0")]).toEqual(
      ["on", "empty", "empty", "on", "on", "empty", "on"],
    );
    for (const id of ["lane:voice", "lane:band", "original", "drums", "bank:b1", "part:0"] as const) {
      const muted = setTrackMute([sec], 0, id, true)[0]!;
      expect(st(id, muted)).toBe("off");
      expect(setTrackMute([muted], 0, id, false)).toEqual([sec]);
    }
    expect(cellState(ctx, { sceneIndex: 3, bars: 1 }, "drums")).toBe("empty");
  });
  it("drums and parts stay in drumsOff and mutedParts", () => {
    expect(setTrackMute([sec], 0, "drums", true)[0]?.overrides).toEqual({ drumsOff: true });
    expect(setTrackMute([sec], 0, "part:2", true)[0]?.overrides).toEqual({ mutedParts: [2] });
    expect(setTrackMute([sec], 0, "lane:voice", true)[0]?.overrides).toEqual({ trackMutes: ["lane:voice"] });
  });
  it("with no Track_Mutes the bar plan is the song-builder plan", () => {
    const s = { sceneIndex: 0, bars: 4, overrides: { fill: 7, mutedParts: [0] } };
    const p = barPlan(s, scene, 3);
    expect({ drums: p.drums, mutedParts: p.mutedParts }).toEqual(sectionBarPlan(s, scene, 3));
    expect(p.mutedBanks.size + p.mutedLanes.size).toBe(0);
  });
});
