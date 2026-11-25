// Feature: guest-spirits, Property P74: an Unavailable_Guest renders silence; available records are unchanged.
// Runs the real bounce() on the stand-in renderer (see tests/app/engine/standInAudio.ts): no real record audio.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defaultPadSettings, emptyBank } from "../../src/app/audio/padBank.js";
import type { PadBank } from "../../src/app/audio/padBank.js";
import type { PadRef } from "../../src/app/audio/padStepRow.js";
import { peakOf } from "../../src/app/audio/level.js";
import { emptyScene } from "../../src/app/audio/sceneModel.js";
import { bounce } from "../../src/app/engine/bounce.js";
import type { BounceDeps, BounceInput, OfflineContextLike } from "../../src/app/engine/bounce.js";
import { createMasterChain } from "../../src/app/engine/masterChain.js";
import { createOfflineDrumKit } from "../../src/app/engine/offlineDrums.js";
import { renderSliceData, toAudioBuffers } from "../../src/app/engine/stretcher.js";
import { createSynthPart } from "../../src/app/engine/synthVoices.js";
import { StandInBuffer, StandInContext, STAND_IN_RATE as SR } from "./engine/standInAudio.js";

const GUEST = "borrowed-record-number-one-aaaaaaaa";

function tone(freq: number): AudioBuffer {
  const data = new Float32Array(2 * SR);
  for (let i = 0; i < data.length; i++) data[i] = 0.5 * Math.sin((2 * Math.PI * freq * i) / SR);
  return new StandInBuffer(1, data.length, SR, [data]) as unknown as AudioBuffer;
}

function bankOf(pads: readonly { index: number; record: string | undefined }[]): PadBank {
  const b = emptyBank("b1", "Bank A");
  const list = [...b.pads];
  for (const p of pads) {
    list[p.index] = {
      slice: p.record === undefined ? { lane: "voice", start: 0.1, end: 0.6 } : { lane: "voice", start: 0.1, end: 0.6, record: p.record },
      settings: defaultPadSettings(),
      label: "x",
    };
  }
  return { ...b, pads: list };
}

async function render(steps: readonly number[], pads: readonly { index: number; record: string | undefined }[], opts: { guest: boolean; hostStem: boolean }): Promise<Float32Array> {
  const padSteps: (PadRef | null)[] = Array.from({ length: 16 }, () => null);
  for (const s of steps) padSteps[s] = { bank: "b1", pad: (pads[0] as { index: number }).index };
  // The host lane is muted so only pads are in the mix, as in the parity test.
  const scene = { ...emptyScene("A"), lanes: { voice: { mute: true, solo: false, locked: false } }, padSteps };
  const input: BounceInput = {
    target: { kind: "scene", sceneIndex: 0 },
    song: [],
    scenes: [scene],
    tempo: 120,
    key: null,
    resolvePatch: () => null,
    stems: new Map(opts.hostStem ? [["voice", tone(220)]] : []),
    guestStems: new Map(opts.guest ? [[`${GUEST}\u0000voice`, tone(330)]] : []),
    laneRates: new Map(),
    credits: { title: "T", artist: "A", date: "1925", players: [], archiveCredit: { text: "UCSB DAHR" } },
    banks: [bankOf(pads)],
  };
  const contexts: StandInContext[] = [];
  const deps: BounceDeps = {
    createContext(length): OfflineContextLike {
      const c = new StandInContext(length);
      contexts.push(c);
      return c as unknown as OfflineContextLike;
    },
    createBufferVoice() {
      throw new Error("no buffer voice expected");
    },
    createStretchVoice: () => Promise.reject(new Error("no stretch")),
    renderSlices: async (ctx, i) => toAudioBuffers(ctx, await renderSliceData(i)),
    createSynthPart,
    createOfflineDrumKit,
    createMasterChain,
  };
  const r = await bounce(input, deps, { onProgress: () => undefined });
  if (!r.ok) throw new Error(`bounce refused: ${r.reason} ${r.message}`);
  const raw = contexts[0]?.rendered;
  if (raw === null || raw === undefined) throw new Error("no render captured");
  return raw;
}

const stepsArb = fc.uniqueArray(fc.integer({ min: 0, max: 15 }), { minLength: 1, maxLength: 4 });
const indexArb = fc.integer({ min: 0, max: 15 });

describe("P74: a guest that is not available renders silence", () => {
  it("renders no sample above 0 when the guest audio is absent, and sound when it is present", async () => {
    // **Validates: Requirements 10.4, 10.5, 11.3, 16.5**
    await fc.assert(
      fc.asyncProperty(stepsArb, indexArb, async (steps, index) => {
        const pads = [{ index, record: GUEST }];
        const silent = await render(steps, pads, { guest: false, hostStem: true });
        expect(peakOf(silent)).toBe(0);
        const heard = await render(steps, pads, { guest: true, hostStem: true });
        expect(peakOf(heard)).toBeGreaterThan(0);
      }),
      { numRuns: 25 },
    );
  }, 120_000);

  it("leaves a host pad unchanged when a guest on the same bank is unavailable", async () => {
    await fc.assert(
      fc.asyncProperty(stepsArb, async (steps) => {
        // Pad 0 is the host's; the guest's pad 1 is never stepped, so the guest cannot change the render.
        const pads = [
          { index: 0, record: undefined },
          { index: 1, record: GUEST },
        ];
        const without = await render(steps, pads, { guest: false, hostStem: true });
        const withGuest = await render(steps, pads, { guest: true, hostStem: true });
        expect(Array.from(withGuest)).toEqual(Array.from(without));
        expect(peakOf(without)).toBeGreaterThan(0);
      }),
      { numRuns: 15 },
    );
  }, 120_000);
});
