// Bounce parity test (song-builder task 10.12; design: "Testing strategy", R9.8, R9.3, R11.7).
//
// Node has no Web Audio, so everything here runs on the stand-in in ./standInAudio.ts: a small
// sample-accurate renderer (gain automation, buffer sources, oscillators, summing at a destination,
// 48 kHz). Its BiquadFilterNode and DynamicsCompressorNode PASS THROUGH, so neither the Sampler's
// low-pass nor the master compressor changes any sample here.
//
// What node verifies:
//   1. Synths and pads: the real createSynthPart, driven the way the live table drives it (a fake
//      Tone Sequence firing the real synthPlayer callback, pads through the same 3 ms fade) and
//      driven by the real bounce(), render the same samples to within -60 dBFS RMS after one
//      master-gain fit.
//   2. Drums: the real offlineDrums kit renders the same samples twice (determinism).
//   3. Peak: the render is audible, and peakGuard holds it at or under -1 dBFS.
//   4. Clicks: no jump above 0.5 between neighbouring samples at Theremin note starts and stops.
//
// What node cannot verify: live-versus-offline DRUM parity. The live drums are Tone synths
// (MembraneSynth, NoiseSynth, MetalSynth) and cannot run in node. The target is -50 dBFS RMS
// between the live kit and offlineDrums, and it can only be measured in the browser check
// (task 18.x). The stand-in's pass-through filters also mean no filter response is checked here.
import { describe, expect, it } from "vitest";

import { sliceSelection } from "../../../src/app/audio/chop";
import { stepSeconds } from "../../../src/app/audio/grid";
import { peakGuard, peakOf } from "../../../src/app/audio/level";
import type { Patch } from "../../../src/app/audio/patchSchema";
import type { SynthPart as ScenePart } from "../../../src/app/audio/rollNotes";
import { emptyScene } from "../../../src/app/audio/sceneModel";
import type { Scene } from "../../../src/app/audio/sceneModel";
import { bounce, BOUNCE_PAD_FADE } from "../../../src/app/engine/bounce";
import type { BounceDeps, BounceInput, OfflineContextLike } from "../../../src/app/engine/bounce";
import { createMasterChain } from "../../../src/app/engine/masterChain";
import { createOfflineDrumKit } from "../../../src/app/engine/offlineDrums";
import { renderSliceData, toAudioBuffers } from "../../../src/app/engine/stretcher";
import { createSynthPart } from "../../../src/app/engine/synthVoices";
import type { SynthPart } from "../../../src/app/engine/synthVoices";
import { createSynthSequence } from "../../../src/app/engine/synthPlayer";
import { StandInBuffer, StandInContext, STAND_IN_RATE as SR } from "./standInAudio";
import { defaultPadSettings, emptyBank } from "../../../src/app/audio/padBank";
import type { PadBank } from "../../../src/app/audio/padBank";
import { resolvePadRef } from "../../../src/app/audio/padStepRow";
import type { PadRef } from "../../../src/app/audio/padStepRow";
import { padVoicePlan } from "../../../src/app/audio/padVoice";
import { cutSlice, startPadVoice, voiceBuffer } from "../../../src/app/engine/padVoices";
import { scheduleTransitions } from "../../../src/app/audio/transitions";
import type { Song } from "../../../src/app/audio/songTimeline";
import { createTapeStage, loudestPeak, playRiser } from "../../../src/app/engine/transitionNodes";


const TEMPO = 120;
const STEP = stepSeconds(TEMPO); // 0.125 s
const BAR_SECONDS = 16 * STEP; // 2 s
const BAR_FRAMES = Math.round(BAR_SECONDS * SR);
const PHRASE = { kind: "voice", start: 0.25, end: 1.25 };

const asBase = (c: StandInContext): BaseAudioContext => c as unknown as BaseAudioContext;
const asNode = (n: unknown): AudioNode => n as AudioNode;

// ---- fixtures: no real audio ----

/** A 2 s mono stem: a 330 Hz sine with a slow swell, so every slice differs. */
function toneStem(): StandInBuffer {
  const data = new Float32Array(2 * SR);
  for (let i = 0; i < data.length; i++) {
    const swell = 0.3 + 0.2 * Math.sin((2 * Math.PI * i) / SR);
    data[i] = swell * Math.sin((2 * Math.PI * 330 * i) / SR);
  }
  return new StandInBuffer(1, data.length, SR, [data]);
}

const patches: Record<string, Patch> = {
  sampler: {
    name: "Test Sampler",
    engine: "sampler",
    schemaVersion: 1,
    params: {
      source: 0, attackMs: 20, decayMs: 300, sustainPct: 70, releaseMs: 200, cutoffHz: 6000, resonanceDb: 2,
      startSec: 0, endSec: 1, loop: 0, glideMs: 0, warblePct: 0, tuneToRecord: 0,
    },
  },
  theremin: {
    name: "Test Theremin",
    engine: "theremin",
    schemaVersion: 1,
    params: { vibratoRateHz: 5, vibratoDepthCents: 0, portamentoMs: 0, tuneToRecord: 0 },
  },
};

function part(patchId: string, notes: { pitch: number; step: number; length: number; velocity: number }[]): ScenePart {
  return { patchId, volume: 80, mute: false, snapMode: "chromatic", bars: 1, notes };
}

/**
 * the-program: the phrase's 8 slices on Pads 9 to 16 of bank b1, as the migration places them.
 * The scene's cells point at the bank (song-builder pads 3 and 5 are bank pads 11 and 13).
 */
const PARITY_BANK: PadBank = (() => {
  const b = emptyBank("b1", "Bank A");
  const pads = [...b.pads];
  sliceSelection({ start: PHRASE.start, end: PHRASE.end }).forEach((s, j) => {
    pads[8 + j] = { slice: { lane: PHRASE.kind, start: s.start, end: s.end }, settings: defaultPadSettings(), label: s.key };
  });
  return { ...b, pads };
})();
function parityScene(): Scene {
  const padSteps: (PadRef | null)[] = Array.from({ length: 16 }, () => null);
  padSteps[4] = { bank: "b1", pad: 10 };
  padSteps[12] = { bank: "b1", pad: 12 };
  return {
    ...emptyScene("A"),
    // The lane is muted so only the synths and pads are in the mix.
    lanes: { voice: { mute: true, solo: false, locked: false } },
    phrase: PHRASE,
    padSteps,
    parts: [
      part("sampler", [{ pitch: 60, step: 0, length: 4, velocity: 110 }]),
      part("theremin", [{ pitch: 69, step: 8, length: 4, velocity: 100 }]),
    ],
  };
}

function withDrums(scene: Scene): Scene {
  const pattern = scene.pattern.map((row) => [...row]);
  for (const s of [0, 4, 8, 12]) (pattern[0] as boolean[])[s] = true; // kick
  for (const s of [4, 12]) (pattern[1] as boolean[])[s] = true; // snare
  for (let s = 0; s < 16; s += 2) (pattern[2] as boolean[])[s] = true; // closed hat
  (pattern[3] as boolean[])[14] = true; // open hat
  (pattern[4] as boolean[])[12] = true; // clap
  return { ...scene, pattern };
}

// ---- bounce path ----

function bounceInput(scene: Scene): BounceInput {
  return {
    target: { kind: "scene", sceneIndex: 0 },
    song: [],
    scenes: [scene],
    tempo: TEMPO,
    key: null,
    resolvePatch: (id) => patches[id] ?? null,
    stems: new Map<string, AudioBuffer>([["voice", toneStem() as unknown as AudioBuffer]]),
    laneRates: new Map(),
    credits: { title: "T", artist: "A", date: "1925", players: [], archiveCredit: { text: "UCSB DAHR" } },
    banks: [PARITY_BANK],
  };
}

interface BounceRun {
  raw: Float32Array;
  wav: Uint8Array;
  gainDb: number;
}

async function runBounce(scene: Scene): Promise<BounceRun> {
  const contexts: StandInContext[] = [];
  const deps: BounceDeps = {
    createContext(length): OfflineContextLike {
      const c = new StandInContext(length);
      contexts.push(c);
      return c as unknown as OfflineContextLike;
    },
    createBufferVoice() {
      throw new Error("the lane is muted: no buffer voice expected");
    },
    createStretchVoice: () => Promise.reject(new Error("no stretch")),
    renderSlices: async (ctx, input) => toAudioBuffers(ctx, await renderSliceData(input)),
    createSynthPart,
    createOfflineDrumKit: createOfflineDrumKit,
    createMasterChain,
  };
  const r = await bounce(bounceInput(scene), deps, { onProgress: () => undefined });
  if (!r.ok) throw new Error(`bounce refused: ${r.reason}`);
  const raw = contexts[0]?.rendered;
  if (raw === null || raw === undefined) throw new Error("no render captured");
  return { raw, wav: r.wav, gainDb: r.gainDb };
}

// ---- live path ----

/** The table's Tone.Sequence, reduced to what synthPlayer needs: a callback we call by hand. */
class FakeSequence {
  static last: FakeSequence | null = null;
  loop = false;
  constructor(readonly callback: (time: number, value: number) => void) {
    FakeSequence.last = this;
  }
  start(): FakeSequence {
    return this;
  }
  dispose(): void {}
}

/**
 * One bar of the live table: the real synthPlayer callback fires at each step time and calls
 * noteOn/noteOff on real createSynthPart voices, as tableCore does. Pads replicate tableCore's
 * soundPad (same PAD_FADE ramps and values).
 */
async function renderLive(scene: Scene, opts: { skipPads?: boolean } = {}): Promise<Float32Array> {
  const ctx = new StandInContext(BAR_FRAMES);
  const master = createMasterChain(asBase(ctx));
  master.output.connect(asNode(ctx.destination));

  const stem = toneStem();
  const from = Math.floor(PHRASE.start * SR);
  const to = Math.ceil(PHRASE.end * SR);
  const window = ctx.createBuffer(1, to - from, SR);
  window.copyToChannel(stem.getChannelData(0).subarray(from, to), 0);
  const pads = toAudioBuffers(
    asBase(ctx),
    await renderSliceData({
      channels: [stem.getChannelData(0)],
      sampleRate: SR,
      slices: sliceSelection({ start: PHRASE.start, end: PHRASE.end }),
      phraseStart: PHRASE.start,
      phraseEnd: PHRASE.end,
      rate: 1,
    }),
  );

  const synths: SynthPart[] = scene.parts.map((p) => {
    const s = createSynthPart(asBase(ctx), asNode(master.input), {
      getPatch: () => patches[p.patchId] ?? null,
      key: () => null,
      getSource: (code) => (code === 0 ? (window as unknown as AudioBuffer) : ((pads[code - 1] as AudioBuffer | undefined) ?? null)),
    });
    s.setVolume(p.mute ? 0 : p.volume / 100);
    return s;
  });

  const soundPad = (buf: AudioBuffer, t: number): void => {
    const fade = Math.min(BOUNCE_PAD_FADE, buf.duration / 2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + fade);
    g.gain.setValueAtTime(1, t + buf.duration - fade);
    g.gain.linearRampToValueAtTime(0, t + buf.duration);
    g.connect(master.input);
    const src = ctx.createBufferSource();
    src.buffer = buf as unknown as StandInBuffer;
    src.connect(g);
    src.start(t);
  };

  const tone = {
    Sequence: FakeSequence,
    Time: () => ({ toSeconds: () => STEP }),
  } as never;
  createSynthSequence(tone, {
    getParts: () => scene.parts,
    noteOn: (i, pitch, velocity, time) => {
      synths[i]?.noteOn(pitch, velocity, time);
    },
    noteOff: (i, pitch, time) => synths[i]?.noteOff(pitch, time),
    getStepSeconds: () => STEP,
  });
  const cb = (FakeSequence.last as FakeSequence).callback;
  for (let g = 0; g < 16; g++) {
    const time = g * STEP;
    cb(time, g);
    // Pad_Step_Row hits, as tableCore's startBankPadAt plays them: a one-shot through the shared builder.
    const pad = resolvePadRef([PARITY_BANK], scene.padSteps[g] ?? null);
    if (opts.skipPads !== true && pad !== null) {
      const plan = { ...padVoicePlan(pad.slice, pad.settings), mode: "one-shot" as const, loop: null };
      const slice = cutSlice(asBase(ctx), stem as unknown as AudioBuffer, pad.slice.start, pad.slice.end);
      startPadVoice(asBase(ctx), asNode(master.input), voiceBuffer(asBase(ctx), slice, plan), plan, time);
    }
  }
  return ctx.render();
}

// ---- measurements ----

/** RMS of (a - g*b) in dBFS, with g the one least-squares master gain that best matches b to a. */
function differenceDb(a: Float32Array, b: Float32Array): number {
  let ab = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] as number) * (b[i] as number);
    bb += (b[i] as number) * (b[i] as number);
  }
  const g = bb > 0 ? ab / bb : 1;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = (a[i] as number) - g * (b[i] as number);
    sum += d * d;
  }
  return 20 * Math.log10(Math.max(Math.sqrt(sum / a.length), 1e-12));
}

function maxJump(x: Float32Array, fromSec: number, toSec: number): number {
  const lo = Math.max(1, Math.floor(fromSec * SR));
  const hi = Math.min(x.length - 1, Math.ceil(toSec * SR));
  let m = 0;
  for (let i = lo; i <= hi; i++) m = Math.max(m, Math.abs((x[i] as number) - (x[i - 1] as number)));
  return m;
}

/** Peak of the 24-bit PCM samples in a WAV written by writeWav. */
function wavPeak(wav: Uint8Array): number {
  const dv = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let p = 12;
  while (p + 8 <= wav.length) {
    const id = String.fromCharCode(wav[p] as number, wav[p + 1] as number, wav[p + 2] as number, wav[p + 3] as number);
    const size = dv.getUint32(p + 4, true);
    if (id === "data") {
      let peak = 0;
      for (let i = p + 8; i + 3 <= p + 8 + size; i += 3) {
        let v = (wav[i] as number) | ((wav[i + 1] as number) << 8) | ((wav[i + 2] as number) << 16);
        if (v & 0x800000) v -= 0x1000000;
        peak = Math.max(peak, Math.abs(v) / 0x800000);
      }
      return peak;
    }
    p += 8 + size + (size % 2);
  }
  throw new Error("no data chunk");
}

const CEILING = Math.pow(10, -1 / 20);

// ---- tests ----

describe("live versus bounce parity (synths and pads)", () => {
  it("a Sampler note, a Theremin note and a Pad hit differ by less than -60 dBFS RMS", async () => {
    const live = await renderLive(parityScene());
    const bounced = (await runBounce(parityScene())).raw;
    expect(bounced.length).toBe(live.length);
    expect(peakOf(live)).toBeGreaterThan(0.001);
    expect(differenceDb(bounced, live)).toBeLessThan(-60);
  });

  it("the measure can fail: a live render missing its pads is well above -60 dBFS", async () => {
    const noPads = await renderLive(parityScene(), { skipPads: true });
    const bounced = (await runBounce(parityScene())).raw;
    expect(differenceDb(bounced, noPads)).toBeGreaterThan(-60);
  });
});

describe("full mix with drums", () => {
  it("bouncing the same scene with drums twice gives identical samples", async () => {
    const a = (await runBounce(withDrums(parityScene()))).raw;
    const b = (await runBounce(withDrums(parityScene()))).raw;
    expect(Array.from(a)).toEqual(Array.from(b));
    const synthsOnly = (await runBounce(parityScene())).raw;
    expect(differenceDb(a, synthsOnly)).toBeGreaterThan(-60); // the drums are really in the mix
  });

  it("offlineDrums renders every voice the same on two fresh contexts", () => {
    const render = (): Float32Array => {
      const ctx = new StandInContext(SR);
      const kit = createOfflineDrumKit(asBase(ctx), asNode(ctx.destination));
      (["kick", "snare", "closed-hat", "open-hat", "clap"] as const).forEach((v, i) => kit.hit(v, i * 0.2));
      return ctx.render();
    };
    const a = render();
    expect(peakOf(a)).toBeGreaterThan(0.001);
    expect(Array.from(render())).toEqual(Array.from(a));
  });

  // Live drums are Tone synths and cannot run in node. Measured in the browser check (task 18.x).
  it.todo("live Tone drums versus offlineDrums: difference RMS under -50 dBFS (browser check, task 18.x)");
});

describe("peak", () => {
  it("the render is audible and peakGuard holds it at or under -1 dBFS", async () => {
    const run = await runBounce(withDrums(parityScene()));
    expect(peakOf(run.raw)).toBeGreaterThan(0.001);
    expect(peakOf(peakGuard(run.raw, -1).samples)).toBeLessThanOrEqual(CEILING + 1e-9);
    expect(run.gainDb).toBeLessThanOrEqual(0);
    expect(wavPeak(run.wav)).toBeLessThanOrEqual(CEILING + 1e-6); // 24-bit rounding
  });

  it("peakGuard attenuates a hot render and never boosts a quiet one", () => {
    const hot = new Float32Array([0, 1.5, -1.2, 0.3]);
    expect(peakOf(peakGuard(hot, -1).samples)).toBeLessThanOrEqual(CEILING + 1e-9);
    const quiet = new Float32Array([0, 0.1, -0.05]);
    expect(Array.from(peakGuard(quiet, -1).samples)).toEqual(Array.from(quiet));
  });
});

// The four built-in engines added in song-builder 12.x. The stand-in sums node outputs into
// AudioParams, so music-box FM and the ether-pad LFO really render. Its filters pass through, so
// the ether-pad low-pass and the bass pluck low-pass are not applied (the pad is then a plain sum
// of naive saws); parity is still meaningful because live and bounce share the stand-in.
const newPatches: Record<string, Patch> = {
  "music-box": { name: "Test Music box", engine: "music-box", schemaVersion: 1, params: { fmRatio: 2, fmDepthPct: 10, decayMs: 500, tuneToRecord: 0 } },
  "parlour-organ": {
    name: "Test Organ", engine: "parlour-organ", schemaVersion: 1,
    params: { drawbar1: 8, drawbar2: 6, drawbar3: 8, drawbar4: 4, drawbar5: 2, drawbar6: 1, drawbar7: 0, drawbar8: 0, drawbar9: 0, tuneToRecord: 0 },
  },
  "ether-pad": { name: "Test Pad", engine: "ether-pad", schemaVersion: 1, params: { detuneCents: 12, cutoffHz: 1200, sweepRateHz: 0.2, attackMs: 400, tuneToRecord: 0 } },
  "upright-bass": { name: "Test Bass", engine: "upright-bass", schemaVersion: 1, params: { subLevelPct: 50, pluckCutoffHz: 1500, decayMs: 600, tuneToRecord: 0 } },
};
Object.assign(patches, newPatches);

describe.each(Object.keys(newPatches))("%s engine", (engine) => {
  // The pad has a 400 ms attack and a 0.8 s release, so it gets one long note that reaches sustain.
  const notes =
    engine === "ether-pad"
      ? [{ pitch: 48, step: 0, length: 8, velocity: 127 }]
      : [
          { pitch: 48, step: 0, length: 4, velocity: 127 },
          { pitch: 55, step: 8, length: 3, velocity: 127 },
        ];
  const scene: Scene = { ...emptyScene("E"), lanes: { voice: { mute: true, solo: false, locked: false } }, parts: [part(engine, notes)] };

  it("live and bounce differ by less than -60 dBFS RMS after one gain fit, and the render is audible", async () => {
    const live = await renderLive(scene);
    const bounced = (await runBounce(scene)).raw;
    expect(bounced.length).toBe(live.length);
    expect(peakOf(live)).toBeGreaterThan(0.001);
    expect(peakOf(bounced)).toBeGreaterThan(0.001);
    expect(differenceDb(bounced, live)).toBeLessThan(-60);
  });

  it("no jump above 0.5 between neighbouring samples at any note start or stop", async () => {
    const { raw } = await runBounce(scene);
    for (const n of notes) {
      const on = n.step * STEP;
      const off = on + n.length * STEP;
      expect(maxJump(raw, on - 0.01, on + 0.05)).toBeLessThan(0.5);
      if (engine === "ether-pad") {
        // The stand-in's low-pass passes through, so the pad is a sum of naive saws whose own
        // wrap jumps reach 0.53 at sustain with velocity 127 (a real low-pass removes them).
        // The 0.5 limit cannot be met here, so the stop is checked against the pad's own
        // steady-state jump just before it: the release must add no jump of its own.
        const steady = maxJump(raw, 0.5, off - 0.01);
        expect(steady).toBeGreaterThan(0.1);
        expect(maxJump(raw, off - 0.01, off + 0.15)).toBeLessThanOrEqual(steady + 1e-6);
      } else {
        expect(maxJump(raw, off - 0.01, off + 0.15)).toBeLessThan(0.5);
      }
    }
    if (engine !== "ether-pad") expect(maxJump(raw, 0, BAR_SECONDS)).toBeLessThan(0.5);
  });
});

describe("no clicks at Theremin note edges", () => {
  const notes = [
    { pitch: 57, step: 0, length: 4, velocity: 127 },
    { pitch: 64, step: 6, length: 3, velocity: 127 },
    { pitch: 69, step: 12, length: 2, velocity: 127 },
  ];
  const scene: Scene = { ...emptyScene("T"), lanes: { voice: { mute: true, solo: false, locked: false } }, parts: [part("theremin", notes)] };

  it("no jump above 0.5 between neighbouring samples around every note start and stop", async () => {
    const { raw } = await runBounce(scene);
    expect(peakOf(raw)).toBeGreaterThan(0.5); // a loud note, so a click would show
    for (const n of notes) {
      const on = n.step * STEP;
      const off = on + n.length * STEP;
      const end = off + 0.12 + 0.01; // release 0.12 s, then the source stops
      expect(maxJump(raw, on - 0.01, on + 0.05)).toBeLessThan(0.5);
      expect(maxJump(raw, off - 0.01, off + 0.02)).toBeLessThan(0.5);
      expect(maxJump(raw, end - 0.01, end + 0.01)).toBeLessThan(0.5);
    }
    expect(maxJump(raw, 0, BAR_SECONDS)).toBeLessThan(0.5);
  });

  it("the jump measure sees a click when one is there", async () => {
    const { raw } = await runBounce(scene);
    const clicked = raw.slice();
    const at = Math.round(0.6 * SR);
    for (let i = at; i < at + 200; i++) clicked[i] = (clicked[i] as number) + 0.9;
    expect(maxJump(clicked, 0.59, 0.61)).toBeGreaterThan(0.5);
  });
});

// ---- transitions in the full render (song-form-polish R3) ----
//
// A Song with a riser in its first Bar and a tape stop. The live side is built the way tableCore builds
// it: the same scheduleTransitions data, the same playRiser and createTapeStage, the tape stage ahead of
// the master chain, and the band stem when there is one.

const SONG_SCENE: Scene = {
  ...emptyScene("S"),
  lanes: { band: { mute: true, solo: false, locked: false }, voice: { mute: true, solo: false, locked: false } },
  parts: [part("theremin", [{ pitch: 57, step: 0, length: 4, velocity: 100 }])],
};
const TRANSITION_SONG: Song = [
  { sceneIndex: 0, bars: 1, overrides: { transition: "riser" } },
  { sceneIndex: 0, bars: 2, overrides: { transition: "tape-stop" } },
  { sceneIndex: 0, bars: 1 },
];
const SONG_SECONDS = 4 * BAR_SECONDS;

function songStems(withBand: boolean): Map<string, AudioBuffer> {
  return new Map<string, AudioBuffer>([[withBand ? "band" : "voice", toneStem() as unknown as AudioBuffer]]);
}
function bandOption(withBand: boolean) {
  return withBand ? { lane: "band", phrase: () => null } : null;
}
function stripTransitions(song: Song): Song {
  return song.map(({ overrides: _o, ...rest }) => rest);
}

async function runSongBounce(song: Song, withBand: boolean): Promise<Float32Array> {
  const contexts: StandInContext[] = [];
  const deps: BounceDeps = {
    createContext(length): OfflineContextLike {
      const c = new StandInContext(length);
      contexts.push(c);
      return c as unknown as OfflineContextLike;
    },
    createBufferVoice() {
      throw new Error("the lanes are muted: no buffer voice expected");
    },
    createStretchVoice: () => Promise.reject(new Error("no stretch")),
    renderSlices: async (ctx, input) => toAudioBuffers(ctx, await renderSliceData(input)),
    createSynthPart,
    createOfflineDrumKit,
    createMasterChain,
  };
  const input: BounceInput = {
    ...bounceInput(SONG_SCENE),
    target: { kind: "song" },
    song,
    scenes: [SONG_SCENE],
    stems: songStems(withBand),
  };
  const r = await bounce(input, deps, { onProgress: () => undefined });
  if (!r.ok) throw new Error(`bounce refused: ${r.reason}`);
  const raw = contexts[0]?.rendered;
  if (raw === null || raw === undefined) throw new Error("no render captured");
  return raw;
}

/** The live path: `leave` drops effects: "all" renders none, "first-bar" drops only those starting in Bar 1. */
async function renderLiveSong(song: Song, withBand: boolean, leave: "none" | "all" | "first-bar" = "none"): Promise<Float32Array> {
  const ctx = new StandInContext(Math.ceil(SONG_SECONDS * 48000));
  const base = asBase(ctx);
  const master = createMasterChain(base);
  master.output.connect(asNode(ctx.destination));
  const stems = songStems(withBand);
  const effects = scheduleTransitions(song, TEMPO, { voiceLane: null, band: bandOption(withBand) }).filter(
    (e) => leave === "none" || (leave === "first-bar" && e.startSeconds >= BAR_SECONDS - 1e-9),
  );
  let dest: AudioNode = asNode(master.input);
  const stops = effects.filter((e) => e.kind === "tape-stop");
  if (stops.length > 0) {
    const stage = createTapeStage(base);
    stage.output.connect(asNode(master.input));
    dest = stage.input;
    for (const e of stops) stage.schedule(e, 0);
  }
  const loud = loudestPeak(stems.values());
  for (const e of effects) if (e.kind === "riser") playRiser(base, dest, e, 0, loud, stems.get("band") ?? null);
  const synth = createSynthPart(base, dest, { getPatch: () => patches.theremin ?? null, key: () => null, getSource: () => null });
  synth.setVolume(0.8);
  let at = 0;
  for (const s of song) {
    for (let b = 0; b < s.bars; b++) {
      synth.noteOn(57, 100, at + b * BAR_SECONDS);
      synth.noteOff(57, at + b * BAR_SECONDS + 4 * STEP);
    }
    at += s.bars * BAR_SECONDS;
    synth.releaseAll(at);
  }
  return ctx.render();
}

describe.each([
  { name: "a noise riser", band: false },
  { name: "a riser made from the band", band: true },
])("live versus bounce parity with transitions: $name", ({ band }) => {
  it("a riser in Bar 1 and a tape stop differ by less than -60 dBFS RMS after one gain fit", async () => {
    const bounced = await runSongBounce(TRANSITION_SONG, band);
    const live = await renderLiveSong(TRANSITION_SONG, band);
    expect(bounced.length).toBe(live.length);
    expect(differenceDb(bounced, live)).toBeLessThan(-60);
  });

  it("the transitions are really in the render: it differs from the same Song with none", async () => {
    const withT = await runSongBounce(TRANSITION_SONG, band);
    const without = await runSongBounce(stripTransitions(TRANSITION_SONG), band);
    expect(peakOf(withT)).toBeGreaterThan(0.001);
    expect(peakOf(without)).toBeGreaterThan(0.001);
    expect(differenceDb(withT, without)).toBeGreaterThan(-60);
    // The riser sits in Bar 1, where the notes alone are quiet before the swell's end.
    let bar1 = 0;
    for (let i = 0; i < BAR_FRAMES; i++) bar1 = Math.max(bar1, Math.abs((withT[i] as number) - (without[i] as number)));
    expect(bar1).toBeGreaterThan(0.001);
  });

  it("the measure can fail: a live render without its transitions, or without Bar 1's riser, is above -60 dBFS", async () => {
    const bounced = await runSongBounce(TRANSITION_SONG, band);
    expect(differenceDb(bounced, await renderLiveSong(TRANSITION_SONG, band, "all"))).toBeGreaterThan(-60);
    expect(differenceDb(bounced, await renderLiveSong(TRANSITION_SONG, band, "first-bar"))).toBeGreaterThan(-60);
  });
});
