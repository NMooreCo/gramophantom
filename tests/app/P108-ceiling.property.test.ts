// mixing-desk task 4.12, Property 108: no sample passes the -1 dBFS ceiling.
// **Validates: Requirements 10.11**
//
// For small generated Songs and Mixes, biased strongly toward loud (every Level +6 dB, Pans at +-100, Master +6 dB, Room on
// with sends at 100%, loud stems and kicks), every WAV the app writes is parsed: the full Bounce of the Song, the Scene
// Bounce, and every mixed and dry Stem_Bounce file. No decoded sample may exceed the 24-bit ceiling code below.
//
// THE 24-BIT THRESHOLD. writeWav and writeWavChannels quantise as v = Math.round(s * 8388607) (src/app/audio/wav.ts).
// The ceiling is 10^(-1/20) = 0.8912509..., so CEILING_CODE = floor(0.8912509... * 8388607) = 7476197... (computed below,
// not hard-coded). A decoded sample's code is |round(v * 8388607)|; it must be <= CEILING_CODE. The guard scales a hair under
// the ceiling, so the largest code it can produce is CEILING_CODE and never one above it.
//
// Stand-in: ChannelModelContext through channelModelDeps (tests/app/engine/deskBounceHelpers.ts).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, withStrip } from "../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId, RoomChoice } from "../../src/app/audio/deskModel.js";
import { DRUM_VOICES } from "../../src/app/audio/grid.js";
import { peakGuard, peakGuardCommon } from "../../src/app/audio/level.js";
import { emptyScene } from "../../src/app/audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../src/app/audio/sceneModel.js";
import type { Song, TransitionKind } from "../../src/app/audio/songTimeline.js";
import { bounce } from "../../src/app/engine/bounce.js";
import type { BounceInput } from "../../src/app/engine/bounce.js";
import { stemBounce } from "../../src/app/engine/stemBounce.js";
import { channelModelDeps, parseWav } from "./engine/deskBounceHelpers.js";
import { StandInBuffer, STAND_IN_RATE as SR } from "./engine/standInAudio.js";

const RUNS = 100;
const TEST_TIMEOUT = 900_000;
const hooks = { onProgress: () => undefined };

const FULL_SCALE = 8388607;
const CEILING = 10 ** (-1 / 20);
/** The largest 24-bit code the ceiling allows: the largest integer <= 10^(-1/20) * 8388607. */
const CEILING_CODE = Math.floor(CEILING * FULL_SCALE);

interface Fx {
  tempo: number;
  scenes: { hits: [number, number][] }[];
  song: { scene: number; transition: TransitionKind | null }[];
  kinds: ("voice" | "band")[];
  amp: number;
}

const IDS: MixTrackId[] = ["original", "drums", "lane:voice", "lane:band", "bank:ghost", "part:3"];
const KICK = DRUM_VOICES.indexOf("kick");

const hitArb = fc.oneof(
  { arbitrary: fc.tuple(fc.constant(KICK), fc.integer({ min: 0, max: 15 })), weight: 3 },
  { arbitrary: fc.tuple(fc.integer({ min: 0, max: DRUM_VOICES.length - 1 }), fc.integer({ min: 0, max: 15 })), weight: 1 },
);
const fxArb: fc.Arbitrary<Fx> = fc.integer({ min: 1, max: 2 }).chain((n) =>
  fc.record({
    tempo: fc.integer({ min: 180, max: 240 }),
    scenes: fc.array(fc.record({ hits: fc.array(hitArb, { minLength: 1, maxLength: 6 }) }), { minLength: n, maxLength: n }),
    song: fc.array(
      fc.record({
        scene: fc.integer({ min: 0, max: n - 1 }),
        transition: fc.constantFrom<TransitionKind | null>(null, null, "riser", "drop", "tape-stop"),
      }),
      { minLength: 1, maxLength: 2 },
    ),
    kinds: fc.constantFrom<("voice" | "band")[]>(["voice", "band"], ["voice", "band"], ["voice"], ["band"], []),
    amp: fc.constantFrom(0.1, 0.5, 0.95, 1, 1),
  }),
);

interface StripSpec {
  level: number;
  pan: number;
  send: number;
  mute: boolean;
  solo: boolean;
}
const stripArb: fc.Arbitrary<StripSpec> = fc.record({
  level: fc.constantFrom(6, 6, 6, 6, 3, 0, -6, Number.NEGATIVE_INFINITY),
  pan: fc.constantFrom(-100, -100, 100, 100, 0, 40),
  send: fc.constantFrom(100, 100, 100, 50, 0),
  mute: fc.constantFrom(false, false, false, false, false, true),
  solo: fc.constantFrom(false, false, false, false, false, false, true),
});
const mixParts = fc.record({
  specs: fc.array(stripArb, { minLength: IDS.length, maxLength: IDS.length }),
  master: fc.constantFrom(6, 6, 6, 3, 0, -6),
  room: fc.constantFrom<RoomChoice>("parlour", "dance-hall", "picture-palace", "picture-palace", "off"),
});

function build(specs: readonly StripSpec[], master: number, room: RoomChoice): DeskMix {
  let mix: DeskMix = { ...DEFAULT_MIX, master, room };
  IDS.forEach((id, i) => {
    mix = withStrip(mix, id, specs[i] as StripSpec);
  });
  return mix;
}

const credits = {
  title: "Fixture Title",
  artist: "Fixture Artist",
  date: "1925",
  players: ["First Player"],
  archiveCredit: { text: "UCSB DAHR", url: "https://adp.library.ucsb.edu/" },
};

function tone(seconds: number, hz: number, amp: number): AudioBuffer {
  const data = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < data.length; i++) data[i] = amp * Math.sin((2 * Math.PI * hz * i) / SR);
  return new StandInBuffer(1, data.length, SR, [data]) as unknown as AudioBuffer;
}

function sceneOf(index: number, hits: readonly [number, number][]): Scene {
  const base = emptyScene(String.fromCharCode(65 + index));
  const pattern = base.pattern.map((row) => [...row]);
  for (const [voice, step] of hits) (pattern[voice] as boolean[])[step] = true;
  return { ...base, pattern };
}

function inputOf(fx: Fx, mix: DeskMix, dry: boolean, target: BounceInput["target"]): BounceInput {
  const scenes: SceneSlot[] = [...fx.scenes.map((s, i) => sceneOf(i, s.hits)), ...Array.from({ length: 8 - fx.scenes.length }, () => null)];
  const song: Song = fx.song.map((s) => ({ sceneIndex: s.scene, bars: 1, ...(s.transition === null ? {} : { overrides: { transition: s.transition } }) }));
  return {
    target,
    song,
    scenes,
    tempo: fx.tempo,
    key: null,
    resolvePatch: () => null,
    stems: new Map(fx.kinds.map((k) => [k, tone(4, k === "voice" ? 220 : 330, fx.amp)] as const)),
    laneRates: new Map(),
    credits,
    desk: { mix, ids: IDS, dry },
  };
}

/** The largest absolute 24-bit code in a WAV. */
function peakCode(wav: Uint8Array): number {
  let peak = 0;
  for (const ch of parseWav(wav).samples) for (const v of ch) peak = Math.max(peak, Math.abs(Math.round(v * FULL_SCALE)));
  return peak;
}

interface Seen {
  files: number;
  loud: number;
}

/** Bounces everything for one Song and Mix and checks every file. */
async function checkAll(fx: Fx, mix: DeskMix, seen: Seen): Promise<void> {
  const check = (label: string, wav: Uint8Array, gainDb: number): void => {
    expect(peakCode(wav), `${label} passes the ceiling code ${CEILING_CODE}`).toBeLessThanOrEqual(CEILING_CODE);
    expect(gainDb, `${label} guard only attenuates`).toBeLessThanOrEqual(0);
    seen.files++;
    if (gainDb < 0) seen.loud++;
  };
  const song = await bounce(inputOf(fx, mix, false, { kind: "song" }), channelModelDeps(), hooks);
  if (song.ok) check("full Bounce", song.wav, song.gainDb);
  const scene = await bounce(inputOf(fx, mix, false, { kind: "scene", sceneIndex: 0 }), channelModelDeps(), hooks);
  if (scene.ok) check("Scene Bounce", scene.wav, scene.gainDb);
  for (const dry of [false, true]) {
    const stems = await stemBounce(inputOf(fx, mix, dry, { kind: "song" }), channelModelDeps(), hooks);
    if (stems.ok) for (const f of stems.files) check(`${dry ? "dry" : "mixed"} stem ${f.track.name}`, f.wav, f.gainDb);
  }
}

describe("P108: no sample passes the -1 dBFS ceiling", () => {
  it("states the exact 24-bit threshold", () => {
    expect(CEILING_CODE).toBe(Math.floor(10 ** (-1 / 20) * 8388607));
    expect(CEILING_CODE).toBeLessThan(Math.round(CEILING * FULL_SCALE) + 1);
    expect(CEILING_CODE / FULL_SCALE).toBeLessThanOrEqual(CEILING);
    expect((CEILING_CODE + 1) / FULL_SCALE).toBeGreaterThan(CEILING);
  });

  it(
    "every Bounce, Scene Bounce and Stem_Bounce file of generated Songs and Mixes stays at or under the ceiling",
    async () => {
      const seen: Seen = { files: 0, loud: 0 };
      await fc.assert(
        fc.asyncProperty(fxArb, mixParts, async (fx, { specs, master, room }) => {
          await checkAll(fx, build(specs, master, room), seen);
        }),
        { numRuns: RUNS, endOnFailure: false },
      );
      expect(seen.files, "too few files were checked").toBeGreaterThanOrEqual(RUNS);
      expect(seen.loud, "the guard never had to attenuate, so the generator is not loud enough").toBeGreaterThan(0);
    },
    TEST_TIMEOUT,
  );

  it(
    "example: every Level +6, every Pan full left or right, Master +6 keeps the Bounce and every Stem file under the ceiling",
    async () => {
      const fx: Fx = {
        tempo: 200,
        scenes: [{ hits: [[KICK, 0], [KICK, 4], [KICK, 8], [KICK, 12], [DRUM_VOICES.indexOf("closed-hat"), 2]] }],
        song: [{ scene: 0, transition: null }],
        kinds: ["voice", "band"],
        amp: 1,
      };
      const specs: StripSpec[] = IDS.map((_, i) => ({ level: 6, pan: i % 2 === 0 ? -100 : 100, send: 100, mute: false, solo: false }));
      const mix = build(specs, 6, "picture-palace");
      const seen: Seen = { files: 0, loud: 0 };
      await checkAll(fx, mix, seen);
      expect(seen.files).toBeGreaterThan(2);
      expect(seen.loud, "the worst case must make the guard attenuate").toBeGreaterThan(0);
      // Bounce and every file of both Stem modes, explicitly.
      const full = await bounce(inputOf(fx, mix, false, { kind: "song" }), channelModelDeps(), hooks);
      expect(full.ok).toBe(true);
      if (full.ok) expect(peakCode(full.wav)).toBeLessThanOrEqual(CEILING_CODE);
      for (const dry of [false, true]) {
        const r = await stemBounce(inputOf(fx, mix, dry, { kind: "song" }), channelModelDeps(), hooks);
        expect(r.ok).toBe(true);
        if (r.ok) {
          expect(r.files.length).toBeGreaterThan(0);
          for (const f of r.files) expect(peakCode(f.wav)).toBeLessThanOrEqual(CEILING_CODE);
        }
      }
    },
    TEST_TIMEOUT,
  );

  it("the guard only attenuates, and a quiet input comes back with gainDb 0", () => {
    const sample = fc.double({ min: -4, max: 4, noNaN: true });
    fc.assert(
      fc.property(fc.array(sample, { maxLength: 64 }), (xs) => {
        const one = peakGuard(xs, -1);
        expect(one.gainDb).toBeLessThanOrEqual(0);
        for (const v of one.samples) expect(Math.abs(v)).toBeLessThanOrEqual(CEILING);
        const two = peakGuardCommon([xs, xs.map((v) => -v / 2)], -1);
        expect(two.gainDb).toBeLessThanOrEqual(0);
        for (const ch of two.channels) for (const v of ch) expect(Math.abs(v)).toBeLessThanOrEqual(CEILING);
      }),
      { numRuns: RUNS },
    );
    const quiet = fc.array(fc.double({ min: -CEILING, max: CEILING, noNaN: true }).map((v) => Math.fround(v)).filter((v) => Math.abs(v) <= CEILING), { maxLength: 64 });
    fc.assert(
      fc.property(quiet, (xs) => {
        const one = peakGuard(xs, -1);
        expect(one.gainDb).toBe(0);
        expect(Array.from(one.samples)).toEqual(xs);
        const two = peakGuardCommon([xs, xs], -1);
        expect(two.gainDb).toBe(0);
        expect(Array.from(two.channels[0] as Float32Array)).toEqual(xs);
      }),
      { numRuns: RUNS },
    );
  });
});
