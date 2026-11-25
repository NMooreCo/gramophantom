// mixing-desk task 4.10, Property 105: stem files sum to the full mix before the master stage.
// **Validates: Requirements 8.16**
//
// For small generated Songs and Mixes (Dry stems off), every Bounce_Track the Stem_Bounce renders is rendered here the
// way stemBounce does it (renderTrack when its plan is mono, renderChannels when it is stereo, `{ only: track.id, chain: false }`),
// BEFORE each file's own attenuation. The full signal before Master_Level, the master chain and the peak guard is
// `renderChannels(..., { only: null, chain: false })` (deskPlanFor forces the master to 1 when chain is false). The stems are
// summed per channel (a mono file counts on both channels, a shorter file, with no tail, is padded with zeros) and compared
// with the full render sample by sample within 1 / 2^23 of full scale.
//
// Stand-in: ChannelModelContext (tests/app/engine/deskBounceHelpers.ts) models channels, the pan merger and the room
// convolver as a linear time-invariant FIR. The identity depends only on linearity.
//
// Two recorded deviations (.kiro/specs/mixing-desk/notes.md, task 4.10), both with the exact 1 / 2^23 tolerance kept:
//   1. The Song's own samples are compared for every case. The Room tail is compared too unless some file is shorter than
//      the full render: R7.7 and R8.8 give a file with no send no tail, so a drum hit ringing past the Song's end is in the
//      full render's tail but not in that file. The "deviation 1" example shows it.
//   2. Cases whose per-sample sum of |file| (or the full render) reaches full scale are skipped: Float32 sums at or above
//      1.0 round by up to 2^-24 per addition, so three files can differ by more than 2^-23 from rounding alone.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, withStrip } from "../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId, RoomChoice } from "../../src/app/audio/deskModel.js";
import { DRUM_VOICES } from "../../src/app/audio/grid.js";
import { emptyScene } from "../../src/app/audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../src/app/audio/sceneModel.js";
import type { Song, TransitionKind } from "../../src/app/audio/songTimeline.js";
import { deskPlanFor, planBounce, renderChannels, renderTrack } from "../../src/app/engine/bounce.js";
import type { BounceInput, RenderOptions } from "../../src/app/engine/bounce.js";
import { stemBounce } from "../../src/app/engine/stemBounce.js";
import { channelModelDeps } from "./engine/deskBounceHelpers.js";
import { StandInBuffer, STAND_IN_RATE as SR } from "./engine/standInAudio.js";

const RUNS = 100;
const TEST_TIMEOUT = 900_000;
const TOLERANCE = 1 / 2 ** 23;
const hooks = { onProgress: () => undefined };

// ---------------------------------------------------------------------------
// The Song and the Mix, as plain data

interface Fx {
  tempo: number;
  scenes: { hits: [number, number][] }[];
  song: { scene: number; transition: TransitionKind | null }[];
  kinds: ("voice" | "band")[];
}

// The Transitions_Track routes through no strip (R8.10), so it has no Mix_Track_Id here.
const IDS: MixTrackId[] = ["original", "drums", "lane:voice", "lane:band", "bank:ghost", "part:3"];

const hitArb = fc.tuple(fc.integer({ min: 0, max: DRUM_VOICES.length - 1 }), fc.integer({ min: 0, max: 15 }));
const fxArb: fc.Arbitrary<Fx> = fc.integer({ min: 1, max: 2 }).chain((n) =>
  fc.record({
    tempo: fc.integer({ min: 180, max: 240 }),
    scenes: fc.array(fc.record({ hits: fc.array(hitArb, { maxLength: 3 }) }), { minLength: n, maxLength: n }),
    song: fc.array(
      fc.record({
        scene: fc.integer({ min: 0, max: n - 1 }),
        transition: fc.constantFrom<TransitionKind | null>(null, null, "riser", "drop", "tape-stop"),
      }),
      { minLength: 1, maxLength: 2 },
    ),
    kinds: fc.subarray(["voice", "band"] as const).map((k) => [...k]),
  }),
);

interface StripSpec {
  level: number;
  pan: number;
  send: number;
  mute: boolean;
  solo: boolean;
}
const levelArb = fc.constantFrom(Number.NEGATIVE_INFINITY, -60, -30, -6, -0.5, 0, 0, 0, 0.5, 3, 6);
const stripArb: fc.Arbitrary<StripSpec> = fc.record({
  level: levelArb,
  pan: fc.constantFrom(-100, -40, 0, 0, 0, 1, 40, 100),
  send: fc.constantFrom(0, 0, 0, 10, 50, 100),
  mute: fc.constantFrom(false, false, false, true),
  solo: fc.constantFrom(false, false, false, false, false, true),
});
const mixArb: fc.Arbitrary<DeskMix> = fc
  .record({
    list: fc.array(stripArb, { minLength: IDS.length, maxLength: IDS.length }),
    master: levelArb,
    room: fc.constantFrom<RoomChoice>("off", "parlour", "dance-hall", "picture-palace"),
  })
  .map(({ list, master, room }) => {
    let mix: DeskMix = { ...DEFAULT_MIX, master, room };
    IDS.forEach((id, i) => {
      mix = withStrip(mix, id, list[i] as StripSpec);
    });
    return mix;
  });

// ---------------------------------------------------------------------------
// Rendering

const credits = {
  title: "Fixture Title",
  artist: "Fixture Artist",
  date: "1925",
  players: ["First Player"],
  archiveCredit: { text: "UCSB DAHR", url: "https://adp.library.ucsb.edu/" },
};

function tone(seconds: number, hz: number): AudioBuffer {
  const data = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < data.length; i++) data[i] = (0.075 + 0.025 * Math.sin((2 * Math.PI * i) / SR)) * Math.sin((2 * Math.PI * hz * i) / SR);
  return new StandInBuffer(1, data.length, SR, [data]) as unknown as AudioBuffer;
}
const STEMS = { voice: tone(4, 220), band: tone(4, 330) };

function sceneOf(index: number, hits: readonly [number, number][]): Scene {
  const base = emptyScene(String.fromCharCode(65 + index));
  const pattern = base.pattern.map((row) => [...row]);
  for (const [voice, step] of hits) (pattern[voice] as boolean[])[step] = true;
  return { ...base, pattern };
}

function inputOf(fx: Fx, mix: DeskMix): BounceInput {
  const scenes: SceneSlot[] = [...fx.scenes.map((s, i) => sceneOf(i, s.hits)), ...Array.from({ length: 8 - fx.scenes.length }, () => null)];
  const song: Song = fx.song.map((s) => ({ sceneIndex: s.scene, bars: 1, ...(s.transition === null ? {} : { overrides: { transition: s.transition } }) }));
  return {
    target: { kind: "song" },
    song,
    scenes,
    tempo: fx.tempo,
    key: null,
    resolvePatch: () => null,
    stems: new Map(fx.kinds.map((k) => [k, STEMS[k]] as const)),
    laneRates: new Map(),
    credits,
    desk: { mix, ids: IDS },
  };
}

interface Comparison {
  /** Worst |sum of stems - full| over the Song's own samples (before any Room tail). */
  worstSong: number;
  /** Worst |sum of stems - full| over the whole full render, the tail included. */
  worstAll: number;
  /** True when some file is shorter than the full render (a file with no send, while another strip's send adds a tail). */
  cut: boolean;
  /** Largest per-sample sum of |file|: below 1, every partial sum stays below full scale. */
  headroom: number;
  stems: number;
  fullChannels: number;
}

/** Sum of the stems against the full render before the master stage. */
async function compare(fx: Fx, mix: DeskMix): Promise<Comparison> {
  const input = inputOf(fx, mix);
  const deps = channelModelDeps();
  const planned = planBounce(input);

  // The Tracks the Stem_Bounce really renders (it skips Silent_Strips and Tracks that play nothing).
  const result = await stemBounce(input, deps, hooks);
  const tracks = result.ok ? result.files.map((f) => f.track) : [];

  // The full signal before Master_Level, master chain and peak guard (deskPlanFor forces master to 1 when chain is false).
  const full = (await renderChannels(input, deps, hooks, planned, { only: null, chain: false })) as Float32Array[];
  const files: Float32Array[][] = [];
  for (const track of tracks) {
    // As stemBounce renders it, before wavOf / wavOfChannels attenuate it.
    const opts: RenderOptions = { only: track.id, chain: false };
    const plan = deskPlanFor(input, planned.schedule, planned.plans, opts);
    if (plan?.channels === 2) files.push((await renderChannels(input, deps, hooks, planned, opts)) as Float32Array[]);
    else files.push([(await renderTrack(input, deps, hooks, planned, opts)) as Float32Array]);
  }
  const fullChannels = full.length;
  for (const f of files) {
    // A stereo stem against a mono full render would break the identity by construction: it must never happen.
    if (f.length === 2) expect(fullChannels, "a stereo stem against a mono full render").toBe(2);
  }
  const songLen = Math.ceil(planned.schedule.totalSeconds * SR);
  const fullLen = full[0]?.length ?? 0;
  const n = Math.max(fullLen, ...files.flatMap((f) => f.map((c) => c.length)));
  let worstSong = 0;
  let worstAll = 0;
  let headroom = 0;
  for (let c = 0; c < fullChannels; c++) {
    const target = full[c] as Float32Array;
    for (let i = 0; i < n; i++) {
      let s = 0;
      let a = 0;
      for (const f of files) {
        // A mono file counts on both channels; a shorter file (no tail) is padded with zeros.
        const v = (f.length === 1 ? f[0] : f[c])?.[i] ?? 0;
        s += v;
        a += Math.abs(v);
      }
      const d = Math.abs(s - (target[i] ?? 0));
      if (i < songLen) worstSong = Math.max(worstSong, d);
      worstAll = Math.max(worstAll, d);
      headroom = Math.max(headroom, a, Math.abs(target[i] ?? 0));
    }
  }
  const cut = files.some((f) => (f[0]?.length ?? 0) < fullLen);
  return { worstSong, worstAll, cut, headroom, stems: files.length, fullChannels };
}

const run100 = { numRuns: RUNS, endOnFailure: false };

describe("P105: stem files sum to the full mix before the master stage", () => {
  it(
    "the stems, summed per channel before attenuation, equal the full signal before Master_Level within 1 / 2^23",
    async () => {
      let whole = 0;
      let skipped = 0;
      await fc.assert(
        fc.asyncProperty(fxArb, mixArb, async (fx, mix) => {
          const r = await compare(fx, mix);
          // Recorded deviation (notes.md, task 4.10, 2): Float32 sums above full scale round to 2^-24 per addition.
          if (r.headroom >= 1) skipped++;
          fc.pre(r.headroom < 1);
          // Every sample of the Song itself, for every Song and Mix.
          expect(r.worstSong, "sum of stems differs from the full render within the Song").toBeLessThanOrEqual(TOLERANCE);
          // The whole render, tail included, whenever no file is cut short (recorded deviation 1, notes.md, task 4.10).
          if (!r.cut) {
            whole++;
            expect(r.worstAll, "sum of stems differs from the full render").toBeLessThanOrEqual(TOLERANCE);
          }
        }),
        { ...run100, maxSkipsPerRun: 1000 },
      );
      // Most cases have no cut file, so the tail is compared too (95 of 100 on the recorded run; 7 skipped for headroom).
      expect(whole, "too few cases compared over the whole render").toBeGreaterThanOrEqual(RUNS / 2);
      expect(skipped, "too many cases skipped for headroom").toBeLessThan(RUNS);
    },
    TEST_TIMEOUT,
  );

  it(
    "example: drums, two lanes, a pan and a Room, every file with a send",
    async () => {
      const fx: Fx = {
        tempo: 200,
        scenes: [{ hits: [[DRUM_VOICES.indexOf("closed-hat"), 0], [DRUM_VOICES.indexOf("open-hat"), 8]] }],
        song: [{ scene: 0, transition: null }],
        kinds: ["voice", "band"],
      };
      let mix: DeskMix = { ...DEFAULT_MIX, master: 6, room: "parlour" };
      mix = withStrip(mix, "lane:voice", { pan: -40, send: 50, level: -6 });
      mix = withStrip(mix, "lane:band", { send: 10 });
      mix = withStrip(mix, "drums", { level: 3, send: 100 });
      const r = await compare(fx, mix);
      expect(r.stems).toBe(3);
      expect(r.fullChannels).toBe(2);
      expect(r.cut).toBe(false);
      expect(r.headroom).toBeLessThan(1);
      expect(r.worstAll).toBeLessThanOrEqual(TOLERANCE);
    },
    TEST_TIMEOUT,
  );

  it(
    "deviation 1: a file with no send has no tail, so a drum hit ringing past the Song's end is only in the full render",
    async () => {
      // Kick on the last beat: it rings past the end of the Bar. Only the voice lane sends to the Room.
      const fx: Fx = { tempo: 180, scenes: [{ hits: [[DRUM_VOICES.indexOf("kick"), 12]] }], song: [{ scene: 0, transition: null }], kinds: ["voice"] };
      const mix = withStrip({ ...DEFAULT_MIX, room: "parlour" }, "lane:voice", { send: 50 });
      const r = await compare(fx, mix);
      expect(r.cut).toBe(true);
      expect(r.worstSong).toBeLessThanOrEqual(TOLERANCE);
      expect(r.worstAll).toBeGreaterThan(TOLERANCE);
    },
    TEST_TIMEOUT,
  );
});
