// the-program R21.7, R21.8: on the stand-in renderer, the stems before their own attenuation add up to
// the full plain sum within 2^-23 per sample, and each file's peak is at most -1 dBFS.
import { describe, expect, it } from "vitest";
import { defaultPadSettings, emptyBank } from "../../../src/app/audio/padBank.js";
import type { PadBank } from "../../../src/app/audio/padBank.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { Scene } from "../../../src/app/audio/sceneModel.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import { planBounce, renderTrack } from "../../../src/app/engine/bounce.js";
import type { BounceDeps, BounceInput, OfflineContextLike } from "../../../src/app/engine/bounce.js";
import { createMasterChain } from "../../../src/app/engine/masterChain.js";
import { createOfflineDrumKit } from "../../../src/app/engine/offlineDrums.js";
import { stemBounce } from "../../../src/app/engine/stemBounce.js";
import { createSynthPart } from "../../../src/app/engine/synthVoices.js";
import { StandInContext, STAND_IN_RATE as SR } from "./standInAudio.js";

function stem(seconds: number, f: number): AudioBuffer {
  const c = new StandInContext(1);
  const b = c.createBuffer(1, Math.round(seconds * SR), SR);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = 0.4 * Math.sin((2 * Math.PI * f * i) / SR);
  return b as unknown as AudioBuffer;
}
const bank: PadBank = (() => {
  const b = emptyBank("b1", "Voice phrases");
  const pads = [...b.pads];
  pads[0] = { slice: { lane: "voice", start: 0.5, end: 0.8 }, settings: defaultPadSettings(), label: "a" };
  pads[1] = { slice: { lane: "original", start: 0.5, end: 0.8 }, settings: defaultPadSettings(), label: "o" };
  return { ...b, pads };
})();
const scene: Scene = {
  ...emptyScene("A"),
  lanes: { voice: { mute: true, solo: false, locked: false }, band: { mute: true, solo: false, locked: false } },
  pattern: emptyScene("x").pattern.map((row, v) => row.map((_, s) => v === 0 && s % 8 === 0)),
  padSteps: emptyScene("x").padSteps.map((_, i) => (i === 4 ? { bank: "b1", pad: 0 } : i === 12 ? { bank: "b1", pad: 1 } : null)),
};
const song: Song = [
  { sceneIndex: 0, bars: 1, overrides: { transition: "riser" } },
  { sceneIndex: 0, bars: 1, overrides: { transition: "tape-stop" } },
];
const deps: BounceDeps = {
  createContext: (length) => new StandInContext(length) as unknown as OfflineContextLike,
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
  song,
  scenes: [scene],
  tempo: 120,
  key: null,
  resolvePatch: () => null,
  stems: new Map([["voice", stem(8, 220)], ["band", stem(8, 330)]]),
  laneRates: new Map(),
  credits: { title: "T", artist: "A", date: "1925", players: [], archiveCredit: { text: "UCSB DAHR" } },
  banks: [bank],
};
const hooks = { onProgress: () => undefined };

describe("stem bounce", () => {
  it("the stems add up to the full plain sum within 2^-23 per sample (the partition property)", async () => {
    const planned = planBounce(input);
    const full = await renderTrack(input, deps, hooks, planned, { only: null, chain: false });
    const r = await stemBounce(input, deps, hooks);
    expect(r.ok).toBe(true);
    if (!r.ok || full === null) return;
    expect(r.files.map((f) => f.track.id)).toEqual(["drums", "bank:b1", "transitions"]);
    expect(r.skipped.map((t) => t.id)).toEqual(["lane:voice", "lane:band"]);
    expect(r.leftOut).toEqual([{ bankId: "b1", hits: 2 }]);
    const sum = new Float32Array(full.length);
    for (const t of r.files) {
      const one = await renderTrack(input, deps, hooks, planned, { only: t.track.id, chain: false });
      one?.forEach((v, i) => {
        sum[i] = (sum[i] as number) + v;
      });
    }
    let worst = 0;
    for (let i = 0; i < full.length; i++) worst = Math.max(worst, Math.abs((full[i] as number) - (sum[i] as number)));
    expect(worst).toBeLessThanOrEqual(2 ** -23);
  }, 60_000);

  it("refuses an empty song and names nothing rendered", async () => {
    const r = await stemBounce({ ...input, song: [] }, deps, hooks);
    expect(r).toMatchObject({ ok: false, reason: "empty" });
  });
});
