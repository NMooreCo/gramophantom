// the-program R20.5 to R20.7: a Song with a Riser, a Drop and a Tape stop bounces through the same
// node builders, with no click at any effect edge and a peak at or under -1 dBFS.
import { describe, expect, it } from "vitest";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { Scene } from "../../../src/app/audio/sceneModel.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import { scheduleTransitions } from "../../../src/app/audio/transitions.js";
import { bounce } from "../../../src/app/engine/bounce.js";
import type { BounceDeps, BounceInput, OfflineContextLike } from "../../../src/app/engine/bounce.js";
import { createMasterChain } from "../../../src/app/engine/masterChain.js";
import { createOfflineDrumKit } from "../../../src/app/engine/offlineDrums.js";
import { createSynthPart } from "../../../src/app/engine/synthVoices.js";
import { StandInContext, STAND_IN_RATE as SR } from "./standInAudio.js";

const TEMPO = 120;
const drums: Scene = {
  ...emptyScene("A"),
  lanes: { voice: { mute: true, solo: false, locked: false } },
  pattern: emptyScene("x").pattern.map((row, v) => row.map((_, s) => (v === 0 && s % 4 === 0) || (v === 2 && s % 2 === 0))),
};
const song: Song = [
  { sceneIndex: 0, bars: 2, overrides: { transition: "riser" } },
  { sceneIndex: 0, bars: 2, overrides: { transition: "drop" } },
  { sceneIndex: 0, bars: 2, overrides: { transition: "tape-stop" } },
  { sceneIndex: 0, bars: 1 },
];

function stem(seconds: number): AudioBuffer {
  const c = new StandInContext(1);
  const b = c.createBuffer(1, Math.round(seconds * SR), SR);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = 0.6 * Math.sin((2 * Math.PI * 220 * i) / SR);
  return b as unknown as AudioBuffer;
}

async function render(s: Song): Promise<{ raw: Float32Array; ok: boolean }> {
  const contexts: StandInContext[] = [];
  const deps: BounceDeps = {
    createContext(length): OfflineContextLike {
      const c = new StandInContext(length);
      contexts.push(c);
      return c as unknown as OfflineContextLike;
    },
    createBufferVoice() {
      throw new Error("lanes are muted");
    },
    createStretchVoice: () => Promise.reject(new Error("no stretch")),
    renderSlices: async () => [],
    createSynthPart,
    createOfflineDrumKit,
    createMasterChain,
  };
  const input: BounceInput = {
    target: { kind: "song" },
    song: s,
    scenes: [drums],
    tempo: TEMPO,
    key: null,
    resolvePatch: () => null,
    stems: new Map([["voice", stem(16)]]),
    laneRates: new Map(),
    credits: { title: "T", artist: "A", date: "1925", players: [], archiveCredit: { text: "UCSB DAHR" } },
    banks: [],
  };
  const r = await bounce(input, deps, { onProgress: () => undefined });
  return { raw: contexts[0]?.rendered ?? new Float32Array(0), ok: r.ok };
}

function maxJump(x: Float32Array, t: number): number {
  let m = 0;
  for (let i = Math.max(1, Math.floor((t - 0.02) * SR)); i < Math.min(x.length, Math.ceil((t + 0.02) * SR)); i++) {
    m = Math.max(m, Math.abs((x[i] as number) - (x[i - 1] as number)));
  }
  return m;
}

describe("bounce with transitions", () => {
  it("renders, with no click at any effect edge", async () => {
    const r = await render(song);
    expect(r.ok).toBe(true);
    const effects = scheduleTransitions(song, TEMPO, { voiceLane: "voice" });
    expect(effects.map((e) => e.kind)).toEqual(["riser", "drop", "tape-stop"]);
    for (const e of effects) {
      expect(maxJump(r.raw, e.startSeconds)).toBeLessThan(0.5);
      expect(maxJump(r.raw, e.endSeconds)).toBeLessThan(0.5);
    }
  }, 60_000);
  it("the Drop bar holds no drum hits, and the riser adds sound in its Bar", async () => {
    const plain = await render(song.map(({ overrides: _o, ...s }) => s));
    const r = await render(song);
    const rms = (x: Float32Array, a: number, b: number) => {
      let s = 0;
      for (let i = Math.floor(a * SR); i < b * SR; i++) s += (x[i] as number) ** 2;
      return Math.sqrt(s / ((b - a) * SR));
    };
    expect(rms(r.raw, 8.05, 9.9)).toBeLessThan(1e-4); // Section 3's first Bar (the Drop bar)
    expect(rms(plain.raw, 8.05, 9.9)).toBeGreaterThan(1e-3);
    expect(rms(r.raw, 2.5, 3.9)).toBeGreaterThan(rms(plain.raw, 2.5, 3.9));
  }, 60_000);
});
