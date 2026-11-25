// mixing-desk task 4.11, Property 106: dry stems do not depend on the Mix.
// **Validates: Requirements 8.17**
//
// For small generated Songs and Mixes, the Stem_Bounce with "Dry stems" on is compared with the dry Stem_Bounce of a
// reference Mix: the Default_Mix plus the same Strip_Mute, the same Strip_Solo and the same Silent_Strip-by-Level
// (a Level of minus infinity stays minus infinity; every other Level, Pan, Room_Send, the Master_Level and the
// Room_Choice are reset to their defaults). Compared: the ok flag, the file list (Track id and name), the bytes of every
// file, every file's gain, and the skipped list with reasons. Reasons are compared as well, because the reference keeps the
// same cause for every Silent_Strip (the reference's "level at minus infinity" is the Mix's own). Every file must be mono.
// Why minus infinity stays in the reference: see notes.md, task 4.11 (R8.4 against R8.17).
//
// Stand-in: ChannelModelContext through channelModelDeps (tests/app/engine/deskBounceHelpers.ts).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, withStrip } from "../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId, RoomChoice } from "../../src/app/audio/deskModel.js";
import { DRUM_VOICES } from "../../src/app/audio/grid.js";
import { emptyScene } from "../../src/app/audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../src/app/audio/sceneModel.js";
import type { Song, TransitionKind } from "../../src/app/audio/songTimeline.js";
import type { BounceInput } from "../../src/app/engine/bounce.js";
import { stemBounce } from "../../src/app/engine/stemBounce.js";
import type { StemBounceResult } from "../../src/app/engine/stemBounce.js";
import { channelModelDeps, parseWav } from "./engine/deskBounceHelpers.js";
import { StandInBuffer, STAND_IN_RATE as SR } from "./engine/standInAudio.js";

const RUNS = 100;
const TEST_TIMEOUT = 900_000;
const hooks = { onProgress: () => undefined };

interface Fx {
  tempo: number;
  scenes: { hits: [number, number][] }[];
  song: { scene: number; transition: TransitionKind | null }[];
  kinds: ("voice" | "band")[];
}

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
const levelArb = fc.constantFrom(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, -60, -30, -6, -0.5, 0, 0, 0.5, 3, 6);
const stripArb: fc.Arbitrary<StripSpec> = fc.record({
  level: levelArb,
  pan: fc.constantFrom(-100, -40, 0, 0, 1, 40, 100),
  send: fc.constantFrom(0, 0, 10, 50, 100),
  mute: fc.constantFrom(false, false, false, true),
  solo: fc.constantFrom(false, false, false, false, false, true),
});
const specsArb = fc.array(stripArb, { minLength: IDS.length, maxLength: IDS.length });
const mixParts = fc.record({
  specs: specsArb,
  master: levelArb,
  room: fc.constantFrom<RoomChoice>("off", "parlour", "dance-hall", "picture-palace"),
});

function build(specs: readonly StripSpec[], master: number, room: RoomChoice): DeskMix {
  let mix: DeskMix = { ...DEFAULT_MIX, master, room };
  IDS.forEach((id, i) => {
    mix = withStrip(mix, id, specs[i] as StripSpec);
  });
  return mix;
}

/** The reference: Default_Mix plus the same mute, solo and silent-by-level status (R8.4 against R8.17). */
function referenceOf(specs: readonly StripSpec[]): DeskMix {
  return build(
    specs.map((s) => ({ level: s.level === Number.NEGATIVE_INFINITY ? s.level : 0, pan: 0, send: 0, mute: s.mute, solo: s.solo })),
    0,
    "off",
  );
}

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
    desk: { mix, ids: IDS, dry: true },
  };
}

const hex = (b: Uint8Array): string => Buffer.from(b).toString("hex");

/** Everything the property compares, as plain data. Files are named by Track and compared by bytes. */
function summary(r: StemBounceResult) {
  if (!r.ok) return { ok: false as const, reason: r.reason, message: r.message };
  return {
    ok: true as const,
    files: r.files.map((f) => ({ id: f.track.id, name: f.track.name, gainDb: f.gainDb, bytes: hex(f.wav) })),
    skipped: r.skipped.map((s) => ({ id: s.id, name: s.name, reason: s.reason ?? null })),
    leftOut: r.leftOut,
    seconds: r.seconds,
  };
}

async function both(fx: Fx, mix: DeskMix, specs: readonly StripSpec[]) {
  const given = await stemBounce(inputOf(fx, mix), channelModelDeps(), hooks);
  const reference = await stemBounce(inputOf(fx, referenceOf(specs)), channelModelDeps(), hooks);
  return { given, reference };
}

describe("P106: dry stems do not depend on the Mix", () => {
  it(
    "dry files, gains and skipped list equal the dry Stem_Bounce of the Default_Mix with the same mute, solo and silent strips",
    async () => {
      let withFiles = 0;
      let withSkips = 0;
      await fc.assert(
        fc.asyncProperty(fxArb, mixParts, async (fx, { specs, master, room }) => {
          const { given, reference } = await both(fx, build(specs, master, room), specs);
          expect(summary(given)).toEqual(summary(reference));
          if (given.ok) {
            withFiles++;
            if (given.skipped.some((s) => s.reason !== undefined)) withSkips++;
            for (const f of given.files) {
              const wav = parseWav(f.wav);
              expect(wav.channels, `dry file ${f.track.name} must be mono`).toBe(1);
            }
          }
        }),
        { numRuns: RUNS, endOnFailure: false },
      );
      expect(withFiles, "too few cases produced files").toBeGreaterThanOrEqual(RUNS / 4);
      expect(withSkips, "no case skipped a silent strip").toBeGreaterThan(0);
    },
    TEST_TIMEOUT,
  );

  it(
    "example: Level, Pan, Send, Master and Room on every strip change no dry byte; a minus infinity strip is skipped with its own reason",
    async () => {
      const fx: Fx = {
        tempo: 200,
        scenes: [{ hits: [[DRUM_VOICES.indexOf("closed-hat"), 0], [DRUM_VOICES.indexOf("kick"), 4]] }],
        song: [{ scene: 0, transition: null }],
        kinds: ["voice", "band"],
      };
      const loud: StripSpec = { level: 6, pan: -100, send: 100, mute: false, solo: false };
      const off: StripSpec = { level: Number.NEGATIVE_INFINITY, pan: 40, send: 50, mute: false, solo: false };
      const specs = [loud, loud, loud, off, loud, loud];
      const { given, reference } = await both(fx, build(specs, 6, "picture-palace"), specs);
      expect(summary(given)).toEqual(summary(reference));
      expect(given.ok).toBe(true);
      if (!given.ok) return;
      expect(given.files.length).toBeGreaterThan(0);
      expect(given.skipped.some((s) => s.reason === "level at minus infinity")).toBe(true);
      // The same Song against the Default_Mix with nothing silent: the three loud files are unchanged.
      const plain = await stemBounce(inputOf(fx, DEFAULT_MIX), channelModelDeps(), hooks);
      expect(plain.ok).toBe(true);
      if (!plain.ok) return;
      for (const f of given.files) {
        const same = plain.files.find((p) => p.track.id === f.track.id);
        expect(same, `file ${f.track.name}`).toBeDefined();
        expect(hex(f.wav)).toBe(hex((same as (typeof plain.files)[number]).wav));
      }
    },
    TEST_TIMEOUT,
  );
});
