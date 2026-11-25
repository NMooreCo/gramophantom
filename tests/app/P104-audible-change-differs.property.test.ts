// mixing-desk task 4.9, Property 104: an audible Mix change changes the Bounce.
// **Validates: Requirements 6.11**
//
// For small generated Songs and generated Mixes that differ from the Default_Mix in at least one AUDIBLE way, the full
// Bounce bytes differ from the Default_Mix Bounce of the same Song. Whether a Mix is audible is decided in this file from
// the generated data alone (`audible`, below), never by calling resolveMix, stripNodePlan, needsDesk or soundingStrips.
// Converse: the inaudible changes R6.11 lists give the bytes of the Mix they are compared with.
//
// Stand-in: ChannelModelContext (tests/app/engine/deskBounceHelpers.ts) models channels, the pan merger and the room
// convolver as a linear time-invariant FIR. This property depends only on linearity, not on the exact reverb tail.
//
// Why the cases are built the way they are (so that the 24-bit rounding and the peak guard cannot hide a change):
//   * Sources have signal. Both stems are tones of peak 0.1 (-20 dBFS) that play for the whole Song; drum hits are
//     closed and open hats only (peak 0.18 each, 0.36 at the most when both start together, in the first Bar; a hat that
//     starts later can peak higher, so Songs whose Default_Mix Bounce the guard cuts are discarded, see unguardedDefault), at most 3 hits.
//     The kick (0.9) and the snare are left out: a kick alone is already above the -1 dBFS ceiling (0.891), and a
//     boost would then be cut back to the same peak, which is what the guard is for, not a mixing change.
//   * The Default_Mix Bounce stays below the ceiling (checked: its gain is 0 dB, the guard did nothing). The Mix Bounce is
//     then either below the ceiling and different, or cut to the ceiling and so different from a default that is below it.
//   * Levels lie on the 0.5 dB stops, so every Level change is at least 0.5 dB (6 percent of the signal, thousands of
//     24-bit steps on a 0.1 tone). The smallest finite Level used is -60 dB: 0.1 x 0.001 = 1e-4, about 800 steps.
//   * A Pan other than 0 changes the file from one channel to two, so the bytes differ by construction; the Level, send,
//     mute and solo cases are what test the signal.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, withStrip } from "../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId, RoomChoice } from "../../src/app/audio/deskModel.js";
import { DRUM_VOICES } from "../../src/app/audio/grid.js";
import { emptyScene } from "../../src/app/audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../src/app/audio/sceneModel.js";
import type { Song } from "../../src/app/audio/songTimeline.js";
import { bounce } from "../../src/app/engine/bounce.js";
import type { BounceInput } from "../../src/app/engine/bounce.js";
import { channelModelDeps } from "./engine/deskBounceHelpers.js";
import { StandInBuffer, STAND_IN_RATE as SR } from "./engine/standInAudio.js";

const RUNS = 100;
const TEST_TIMEOUT = 900_000;

// ---------------------------------------------------------------------------
// The Song, as plain data

const CLOSED_HAT = DRUM_VOICES.indexOf("closed-hat");
const OPEN_HAT = DRUM_VOICES.indexOf("open-hat");

interface Fx {
  tempo: number;
  /** Each Scene: its drum hits as [voice index, step]. */
  scenes: { hits: [number, number][] }[];
  /** Each Section plays one Bar of a Scene. */
  song: number[];
  kinds: ("voice" | "band")[];
}

/** Every strip any generated Mix can mention. "original", "bank:ghost" and "part:3" never sound in these Songs. */
const IDS: MixTrackId[] = ["original", "drums", "lane:voice", "lane:band", "bank:ghost", "part:3"];

const hitArb = fc.tuple(fc.constantFrom(CLOSED_HAT, OPEN_HAT), fc.integer({ min: 0, max: 15 }));
const fxArb: fc.Arbitrary<Fx> = fc.integer({ min: 1, max: 2 }).chain((n) =>
  fc.record({
    tempo: fc.integer({ min: 180, max: 240 }),
    scenes: fc.array(fc.record({ hits: fc.array(hitArb, { maxLength: 3 }) }), { minLength: n, maxLength: n }),
    song: fc.array(fc.integer({ min: 0, max: n - 1 }), { minLength: 1, maxLength: 2 }),
    kinds: fc.subarray(["voice", "band"] as const).map((k) => [...k]),
  }),
).filter((fx) => soundingOf(fx).size > 0);

/** Independent oracle: the strips that make sound in the Song. Drums if a played Scene has a hit; a lane if its stem is held. */
function soundingOf(fx: Fx): ReadonlySet<MixTrackId> {
  const out = new Set<MixTrackId>();
  if (fx.song.some((s) => (fx.scenes[s]?.hits.length ?? 0) > 0)) out.add("drums");
  for (const k of fx.kinds) out.add(`lane:${k}`);
  return out;
}

// ---------------------------------------------------------------------------
// The Mix, as plain data

interface StripSpec {
  level: number;
  pan: number;
  send: number;
  mute: boolean;
  solo: boolean;
}
interface MixSpec {
  strips: Record<string, StripSpec>;
  master: number;
  room: RoomChoice;
}

const NEUTRAL: StripSpec = { level: 0, pan: 0, send: 0, mute: false, solo: false };
const levelArb = fc.constantFrom(Number.NEGATIVE_INFINITY, -60, -30, -6, -0.5, 0, 0, 0, 0.5, 3, 6);
const stripArb: fc.Arbitrary<StripSpec> = fc.record({
  level: levelArb,
  pan: fc.constantFrom(-100, -40, 0, 0, 0, 1, 40, 100),
  send: fc.constantFrom(0, 0, 0, 10, 50, 100),
  mute: fc.constantFrom(false, false, false, true),
  solo: fc.constantFrom(false, false, false, false, false, true),
});
const mixSpecArb: fc.Arbitrary<MixSpec> = fc
  .record({
    list: fc.array(stripArb, { minLength: IDS.length, maxLength: IDS.length }),
    master: levelArb,
    room: fc.constantFrom<RoomChoice>("off", "parlour", "dance-hall", "picture-palace"),
  })
  .map(({ list, master, room }) => ({ strips: Object.fromEntries(IDS.map((id, i) => [id, list[i] as StripSpec])), master, room }));

const stripOfSpec = (m: MixSpec, id: string): StripSpec => m.strips[id] ?? NEUTRAL;

function toMix(m: MixSpec): DeskMix {
  let mix: DeskMix = { ...DEFAULT_MIX, master: m.master, room: m.room };
  for (const id of IDS) mix = withStrip(mix, id, stripOfSpec(m, id));
  return mix;
}

/**
 * Independent oracle for "this Mix can be heard against the Default_Mix" (R6.11), from the data alone:
 * a sounding strip that is silenced (mute, Level of minus infinity, or a solo elsewhere), a sounding strip that stays on
 * with a Level other than 0 dB, a Pan other than 0, or a send above 0 while the Room is on, or a Master_Level other than 0 dB.
 * A change on a strip the Song does not play, a Room_Send while the Room is off, and a solo that covers every sounding
 * strip are not audible.
 */
function audible(m: MixSpec, sounding: ReadonlySet<MixTrackId>): boolean {
  const anySolo = IDS.some((id) => stripOfSpec(m, id).solo);
  for (const id of sounding) {
    const s = stripOfSpec(m, id);
    const silenced = s.mute || s.level === Number.NEGATIVE_INFINITY || (anySolo && !s.solo);
    if (silenced) return true;
    if (s.level !== 0 || s.pan !== 0 || (s.send > 0 && m.room !== "off")) return true;
  }
  return m.master !== 0;
}

// ---------------------------------------------------------------------------
// Rendering

const credits = {
  title: "Fixture Title",
  artist: "Fixture Artist",
  date: "1925",
  players: ["First Player", "Second Player"],
  archiveCredit: { text: "UCSB DAHR", url: "https://adp.library.ucsb.edu/" },
};

/** A tone with a peak of 0.1 and a slow swell. */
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
  const song: Song = fx.song.map((sceneIndex) => ({ sceneIndex, bars: 1 }));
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

async function render(fx: Fx, mix: DeskMix): Promise<{ wav: Uint8Array; gainDb: number }> {
  const r = await bounce(inputOf(fx, mix), channelModelDeps(), { onProgress: () => undefined });
  if (!r.ok) throw new Error(`bounce refused: ${r.reason}: ${r.message}`);
  return { wav: r.wav, gainDb: r.gainDb };
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** The Default_Mix Bounce, with the harness check that the guard did nothing to it. */
async function defaultBounce(fx: Fx): Promise<Uint8Array> {
  const d = await render(fx, DEFAULT_MIX);
  expect(d.gainDb, "the Default_Mix Bounce must stay below the -1 dBFS ceiling, or the guard could hide a change").toBe(0);
  return d.wav;
}

/**
 * The Default_Mix Bounce, or null when the guard cut it (its gain is not 0 dB). The hats are real Tone MetalSynth voices
 * run through the stand-in, and a hat's peak depends on the time it starts: the same closed hat at step 13, 232 BPM, peaks
 * low in the first Bar and reaches the ceiling (gain -0.78 dB) in the second. (Found at seeds 622632538 and -441137833.)
 * Such a Song cannot show a change that the guard would hide, so the generated properties discard it with fc.pre.
 */
async function unguardedDefault(fx: Fx): Promise<Uint8Array> {
  const d = await render(fx, DEFAULT_MIX);
  fc.pre(d.gainDb === 0);
  return d.wav;
}

const run100 = { numRuns: RUNS, endOnFailure: false };

// ---------------------------------------------------------------------------
// The property

describe("P104: an audible Mix change changes the Bounce", () => {
  it(
    "a Mix that differs from the Default_Mix in an audible way writes different bytes",
    async () => {
      let cases = 0;
      await fc.assert(
        fc.asyncProperty(fxArb, mixSpecArb, async (fx, spec) => {
          const sounding = soundingOf(fx);
          fc.pre(audible(spec, sounding));
          const base = await unguardedDefault(fx);
          cases++;
          const mixed = await render(fx, toMix(spec));
          expect(sameBytes(base, mixed.wav), "the Bounce of an audible Mix equals the Default_Mix Bounce").toBe(false);
        }),
        run100,
      );
      expect(cases).toBeGreaterThanOrEqual(RUNS);
    },
    TEST_TIMEOUT,
  );

  it(
    "converse: a Mix that changes only what cannot be heard writes the Default_Mix bytes",
    async () => {
      await fc.assert(
        fc.asyncProperty(fxArb, mixSpecArb, fc.boolean(), async (fx, noise, soloAll) => {
          const sounding = soundingOf(fx);
          // Keep every sounding strip neutral (a send is free while the Room is off); the others take any setting. With
          // `soloAll` every sounding strip is soloed, so a solo silences nothing that sounds.
          const strips: Record<string, StripSpec> = {};
          for (const id of IDS) {
            const n = stripOfSpec(noise, id);
            if (sounding.has(id)) strips[id] = { ...NEUTRAL, send: noise.room === "off" ? n.send : 0, solo: soloAll };
            else strips[id] = { ...n, solo: soloAll ? n.solo : false };
          }
          const spec: MixSpec = { strips, master: 0, room: noise.room };
          expect(audible(spec, sounding), "the generator made an audible Mix").toBe(false);
          const base = await unguardedDefault(fx);
          const mixed = await render(fx, toMix(spec));
          expect(sameBytes(base, mixed.wav), "an inaudible Mix changed the bytes").toBe(true);
        }),
        run100,
      );
    },
    TEST_TIMEOUT,
  );

  it(
    "converse: a Silent_Strip's other settings do not change the bytes of the Mix that silences it",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fxArb,
          mixSpecArb,
          stripArb,
          fc.constantFrom<"mute" | "level-off">("mute", "level-off"),
          async (fx, spec, other, how) => {
            const sounding = soundingOf(fx);
            const id = [...sounding][0] as MixTrackId;
            const silencing: StripSpec = how === "mute" ? { ...NEUTRAL, mute: true } : { ...NEUTRAL, level: Number.NEGATIVE_INFINITY };
            const bare: MixSpec = { ...spec, strips: { ...spec.strips, [id]: silencing } };
            // Pan, send and (for a muted strip) Level are free; a solo on the strip would un-silence it, so it stays off.
            const freed: StripSpec = { ...other, solo: false, mute: how === "mute", level: how === "mute" ? other.level : Number.NEGATIVE_INFINITY };
            const more: MixSpec = { ...spec, strips: { ...spec.strips, [id]: freed } };
            const a = await render(fx, toMix(bare));
            const b = await render(fx, toMix(more));
            expect(sameBytes(a.wav, b.wav), "a Silent_Strip's other settings changed the bytes").toBe(true);
          },
        ),
        run100,
      );
    },
    TEST_TIMEOUT,
  );
});

// ---------------------------------------------------------------------------
// Examples: each audible category and each inaudible category on one fixed Song

const FIXED: Fx = {
  tempo: 200,
  scenes: [{ hits: [[CLOSED_HAT, 0], [CLOSED_HAT, 4], [OPEN_HAT, 8]] }],
  song: [0],
  kinds: ["voice", "band"],
};
const mixOf = (f: (m: DeskMix) => DeskMix): DeskMix => f(DEFAULT_MIX);

describe("P104 examples", () => {
  const audibleCases: [string, DeskMix][] = [
    ["Level of the drums +3 dB", mixOf((m) => withStrip(m, "drums", { level: 3 }))],
    ["Level of the voice lane -6 dB", mixOf((m) => withStrip(m, "lane:voice", { level: -6 }))],
    ["Level of the band lane +0.5 dB", mixOf((m) => withStrip(m, "lane:band", { level: 0.5 }))],
    ["Pan of the drums 40", mixOf((m) => withStrip(m, "drums", { pan: 40 }))],
    ["Room send 50 percent with the Parlour on", withStrip({ ...DEFAULT_MIX, room: "parlour" }, "lane:voice", { send: 50 })],
    ["mute the band lane", mixOf((m) => withStrip(m, "lane:band", { mute: true }))],
    ["solo the drums", mixOf((m) => withStrip(m, "drums", { solo: true }))],
    ["voice lane at minus infinity", mixOf((m) => withStrip(m, "lane:voice", { level: Number.NEGATIVE_INFINITY }))],
    ["Master_Level -3 dB", { ...DEFAULT_MIX, master: -3 }],
    ["Master_Level +6 dB", { ...DEFAULT_MIX, master: 6 }],
  ];
  for (const [name, mix] of audibleCases) {
    it(`audible: ${name} changes the bytes`, async () => {
      const base = await defaultBounce(FIXED);
      expect(sameBytes(base, (await render(FIXED, mix)).wav)).toBe(false);
    }, TEST_TIMEOUT);
  }

  const inaudibleCases: [string, DeskMix][] = [
    ["Level, Pan, send, mute of a Track the Song never plays", mixOf((m) => withStrip(withStrip(m, "part:3", { level: 6, pan: 100, send: 100 }), "bank:ghost", { mute: true, level: -30 }))],
    ["a Room_Send while the Room is off", mixOf((m) => withStrip(m, "drums", { send: 100 }))],
    ["a Room choice with no send above 0", { ...DEFAULT_MIX, room: "picture-palace" }],
    ["a solo on every sounding strip", mixOf((m) => withStrip(withStrip(withStrip(m, "drums", { solo: true }), "lane:voice", { solo: true }), "lane:band", { solo: true }))],
  ];
  for (const [name, mix] of inaudibleCases) {
    it(`inaudible: ${name} keeps the Default_Mix bytes`, async () => {
      const base = await defaultBounce(FIXED);
      expect(sameBytes(base, (await render(FIXED, mix)).wav)).toBe(true);
    }, TEST_TIMEOUT);
  }

  it("inaudible: a Level change of a lane whose stem the Song does not hold keeps the Default_Mix bytes", async () => {
    const fx: Fx = { ...FIXED, kinds: ["band"] };
    const base = await defaultBounce(fx);
    const mixed = await render(fx, mixOf((m) => withStrip(m, "lane:voice", { level: 6, pan: -100 })));
    expect(sameBytes(base, mixed.wav)).toBe(true);
  }, TEST_TIMEOUT);

  it("inaudible: a muted strip's Level, Pan and send keep the bytes of the Mix that only mutes it", async () => {
    const muted = mixOf((m) => withStrip(m, "lane:band", { mute: true }));
    const more = { ...withStrip(muted, "lane:band", { level: 6, pan: 100, send: 100 }), room: "dance-hall" as const };
    const a = await render(FIXED, muted);
    const b = await render(FIXED, more);
    expect(sameBytes(a.wav, b.wav)).toBe(true);
  }, TEST_TIMEOUT);

  it("the oracle agrees with the examples on the fixed Song", () => {
    const sounding = soundingOf(FIXED);
    expect([...sounding].sort()).toEqual(["drums", "lane:band", "lane:voice"]);
    expect(audible({ strips: {}, master: 0, room: "off" }, sounding)).toBe(false);
    expect(audible({ strips: { drums: { ...NEUTRAL, pan: 40 } }, master: 0, room: "off" }, sounding)).toBe(true);
    expect(audible({ strips: { drums: { ...NEUTRAL, send: 100 } }, master: 0, room: "off" }, sounding)).toBe(false);
    expect(audible({ strips: { drums: { ...NEUTRAL, send: 100 } }, master: 0, room: "parlour" }, sounding)).toBe(true);
  });
});
