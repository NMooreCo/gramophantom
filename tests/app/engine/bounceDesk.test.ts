// mixing-desk task 4.3 (R7.1 to R7.9, R10.9, R10.10): the stereo output, its INFO chunk, the common peak guard,
// the Room tail and the 600-second limit. Stand-in contexts only: no real AudioContext, no clock, no random.
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, withStrip } from "../../../src/app/audio/deskModel.js";
import type { DeskMix, MixTrackId } from "../../../src/app/audio/deskModel.js";
import { roomTailSeconds } from "../../../src/app/audio/roomImpulse.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../../src/app/audio/sceneModel.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import { writeWav, writeWavChannels } from "../../../src/app/audio/wav.js";
import { BOUNCE_SAMPLE_RATE, bounce, bounceLimit, describeOutput } from "../../../src/app/engine/bounce.js";
import type { BounceInput } from "../../../src/app/engine/bounce.js";
import { depsWithCalls, parseWav } from "./deskBounceHelpers.js";
import type { Call, ParsedWav } from "./deskBounceHelpers.js";
import { StandInBuffer } from "./standInAudio.js";

// ---- fixtures ----

const IDS: MixTrackId[] = ["lane:voice", "lane:band", "drums"];
const hooks = { onProgress: () => undefined };
const credits = {
  title: "Fixture Title",
  artist: "Fixture Artist",
  date: "1925",
  players: ["First Player", "Second Player"],
  archiveCredit: { text: "UCSB DAHR", url: "https://adp.library.ucsb.edu/" },
};

function tone(seconds: number, hz: number, amp: number): AudioBuffer {
  const data = new Float32Array(Math.round(seconds * BOUNCE_SAMPLE_RATE));
  for (let i = 0; i < data.length; i++) data[i] = amp * Math.sin((2 * Math.PI * hz * i) / BOUNCE_SAMPLE_RATE);
  return new StandInBuffer(1, data.length, BOUNCE_SAMPLE_RATE, [data]) as unknown as AudioBuffer;
}

function sceneWithKick(): SceneSlot[] {
  const scene = emptyScene("A");
  const pattern = scene.pattern.map((row) => [...row]);
  for (const s of [0, 4, 8, 12]) (pattern[0] as boolean[])[s] = true;
  return [{ ...scene, pattern }, null, null, null, null, null, null, null];
}

function inputFor(mix: DeskMix | null, over: Partial<BounceInput> = {}, amp = 0.3): BounceInput {
  return {
    target: { kind: "song" },
    song: [{ sceneIndex: 0, bars: 1 }],
    scenes: sceneWithKick(),
    tempo: 120,
    key: null,
    resolvePatch: () => null,
    stems: new Map([["voice", tone(4, 220, amp)], ["band", tone(4, 330, amp)]]),
    laneRates: new Map(),
    credits,
    ...(mix === null ? {} : { desk: { mix, ids: IDS } }),
    ...over,
  };
}

const MONO_MIX: DeskMix = withStrip(DEFAULT_MIX, "drums", { level: -6 });
const PAN_MIX: DeskMix = withStrip(DEFAULT_MIX, "lane:voice", { pan: 50 });
const roomMix = (room: "parlour" | "dance-hall" | "picture-palace"): DeskMix => ({ ...withStrip(DEFAULT_MIX, "lane:voice", { send: 50 }), room });

const peak = (x: Float32Array): number => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);

async function ok(input: BounceInput, calls: Call[] = []): Promise<{ wav: ParsedWav; raw: Uint8Array; gainDb: number }> {
  const r = await bounce(input, depsWithCalls(calls), hooks);
  if (!r.ok) throw new Error(`refused: ${r.reason} ${r.message}`);
  return { wav: parseWav(r.wav), raw: r.wav, gainDb: r.gainDb };
}

// ---- tests ----

describe("writeWavChannels", () => {
  it("writes the same bytes as writeWav for one channel", () => {
    const x = Float32Array.from([0, 0.5, -0.5, 1, -1, 0.25, 0.125]);
    const info = { INAM: "t", IART: "a", ICRD: "1925", ICMT: "c" };
    expect(writeWavChannels([x], 48000, info)).toEqual(writeWav(x, 48000, info));
  });
  it("interleaves two channels at 24 bits with a matching block size", () => {
    const l = Float32Array.from([0.5, -0.5, 0.25]);
    const r = Float32Array.from([-0.25, 0.75, 0]);
    const w = parseWav(writeWavChannels([l, r], 44100, { INAM: "t", IART: "a", ICRD: "1925", ICMT: "c" }));
    expect([w.channels, w.rate, w.bits, w.frames]).toEqual([2, 44100, 24, 3]);
    l.forEach((v, i) => expect(w.samples[0]![i]).toBeCloseTo(v, 6));
    r.forEach((v, i) => expect(w.samples[1]![i]).toBeCloseTo(v, 6));
  });
  it("throws a RangeError for no channels", () => {
    expect(() => writeWavChannels([], 48000, { INAM: "", IART: "", ICRD: "", ICMT: "" })).toThrow(RangeError);
  });
});

describe("a stereo desk bounce", () => {
  it("writes the same INFO fields as a mono bounce", async () => {
    const mono = await ok(inputFor(MONO_MIX));
    const stereo = await ok(inputFor(PAN_MIX));
    expect(mono.wav.channels).toBe(1);
    expect(stereo.wav.channels).toBe(2);
    expect(Object.keys(stereo.wav.info).sort()).toEqual(["ICMT", "ICRD", "IART", "INAM"].sort());
    expect(stereo.wav.info).toEqual(mono.wav.info);
    expect(stereo.wav.info.ICMT).toContain("Players: First Player, Second Player");
  });

  it("has a header channel count of 2 and sound in both channels", async () => {
    const { wav } = await ok(inputFor(PAN_MIX));
    expect(wav.channels).toBe(2);
    expect(wav.bits).toBe(24);
    expect(wav.rate).toBe(BOUNCE_SAMPLE_RATE);
    expect(wav.samples).toHaveLength(2);
    expect(peak(wav.samples[0]!)).toBeGreaterThan(0.01);
    expect(peak(wav.samples[1]!)).toBeGreaterThan(0.01);
  });

  it("applies one common peak-guard gain to both channels", async () => {
    // Loud enough to pass -1 dBFS: the left channel peaks above 1, the right is half of it.
    const loud = withStrip(withStrip(DEFAULT_MIX, "lane:voice", { pan: 50, level: 6 }), "lane:band", { level: 6 });
    const { wav, gainDb } = await ok(inputFor({ ...loud, master: 6 }, {}, 0.6));
    expect(gainDb).toBeLessThan(0);
    const ceiling = 10 ** (-1 / 20);
    expect(peak(wav.samples[0]!)).toBeLessThanOrEqual(ceiling + 1e-6);
    expect(peak(wav.samples[0]!)).toBeGreaterThan(ceiling - 1e-3);
    // The right channel kept its half-level ratio, so no separate gain was applied.
    let checked = 0;
    for (let i = 0; i < wav.frames; i++) {
      const l = wav.samples[0]![i]!;
      if (Math.abs(l) > 0.05) {
        expect(wav.samples[1]![i]! / l).toBeCloseTo(0.5, 3);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it("does not boost a quiet stereo render", async () => {
    const { gainDb } = await ok(inputFor(PAN_MIX, {}, 0.05));
    expect(gainDb).toBe(0);
  });
});

describe("the Room tail", () => {
  it("extends the context length by roomTailSeconds and asks for two channels", async () => {
    const dry: Call[] = [];
    const wet: Call[] = [];
    await ok(inputFor(MONO_MIX), dry);
    const mono = dry[0]!;
    for (const room of ["parlour", "dance-hall", "picture-palace"] as const) {
      wet.length = 0;
      const { wav } = await ok(inputFor(roomMix(room)), wet);
      const tail = roomTailSeconds(room);
      expect(wet[0]).toEqual({ length: Math.ceil((2 + tail) * BOUNCE_SAMPLE_RATE), channels: 2 });
      expect(wet[0]!.length - mono.length).toBe(Math.ceil((2 + tail) * BOUNCE_SAMPLE_RATE) - Math.ceil(2 * BOUNCE_SAMPLE_RATE));
      expect(wav.channels).toBe(2);
      expect(wav.frames).toBe(wet[0]!.length);
    }
  });

  it("adds no tail and no channel when the Room has no audible send", async () => {
    const calls: Call[] = [];
    const { wav } = await ok(inputFor({ ...MONO_MIX, room: "dance-hall" }), calls);
    expect(calls[0]).toEqual({ length: 2 * BOUNCE_SAMPLE_RATE, channels: 1 });
    expect(wav.channels).toBe(1);
  });

  it("takes the default path, with two arguments to createContext, when there is no desk", async () => {
    const calls: Call[] = [];
    const { wav } = await ok(inputFor(null), calls);
    expect(calls[0]).toEqual({ length: 2 * BOUNCE_SAMPLE_RATE, channels: undefined });
    expect(wav.channels).toBe(1);
  });
});

describe("the 600-second limit with a tail", () => {
  const longSong = (bars: number): Song => Array.from({ length: bars }, () => ({ sceneIndex: 0, bars: 1 }));

  it("refuses a Song that fits alone but not with its Room tail, with the existing message and no file", async () => {
    // 299 one-bar Sections at 120 bpm are 598 s; picture-palace adds 3.6 s.
    const tail = roomTailSeconds("picture-palace");
    expect(bounceLimit(598).ok).toBe(true);
    const calls: Call[] = [];
    const r = await bounce(inputFor(roomMix("picture-palace"), { song: longSong(299) }), depsWithCalls(calls), hooks);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("too-long");
    expect(r.message).toBe(bounceLimit(598 + tail).message);
    expect(r.message).toBe("This bounce is 10:02 long. The limit is 10:00.");
    expect("wav" in r).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("refuses a Song over 600 s on its own with the same message", async () => {
    const calls: Call[] = [];
    const r = await bounce(inputFor(MONO_MIX, { song: longSong(301) }), depsWithCalls(calls), hooks);
    expect(r).toMatchObject({ ok: false, reason: "too-long", message: bounceLimit(602).message });
    expect(calls).toHaveLength(0);
  });
});

describe("a Scene Bounce follows the same rules", () => {
  const sceneInput = (mix: DeskMix): BounceInput => inputFor(mix, { target: { kind: "scene", sceneIndex: 0 }, song: [] });

  it("is stereo with a tail and the same INFO fields", async () => {
    const calls: Call[] = [];
    const mono = await ok(sceneInput(MONO_MIX));
    const stereo = await ok(sceneInput(roomMix("dance-hall")), calls);
    const seconds = mono.wav.frames / BOUNCE_SAMPLE_RATE;
    expect(calls[0]).toEqual({ length: Math.ceil((seconds + roomTailSeconds("dance-hall")) * BOUNCE_SAMPLE_RATE), channels: 2 });
    expect(stereo.wav.channels).toBe(2);
    expect(peak(stereo.wav.samples[1]!)).toBeGreaterThan(0.01);
    expect(stereo.wav.info).toEqual(mono.wav.info);
  });
});

describe("describeOutput", () => {
  it("describes a mono default, a pan, a room and both", () => {
    expect(describeOutput(inputFor(null))).toEqual({ plan: { channels: 1, cause: null, tailSeconds: 0 }, mode: "mixed", records: [] });
    expect(describeOutput(inputFor(PAN_MIX)).plan).toEqual({ channels: 2, cause: "pan", tailSeconds: 0 });
    expect(describeOutput(inputFor(roomMix("parlour"))).plan).toEqual({ channels: 2, cause: "room", tailSeconds: roomTailSeconds("parlour") });
    const both = withStrip(roomMix("parlour"), "lane:band", { pan: -30 });
    expect(describeOutput(inputFor(both)).plan.cause).toBe("pan-and-room");
  });

  it("reports dry mode as mono with no tail, and reads only the keys of the stems", () => {
    const keysOnly = new Map([["voice", undefined], ["band", undefined]]) as unknown as ReadonlyMap<string, AudioBuffer>;
    const input = inputFor(roomMix("parlour"), { stems: keysOnly });
    const dry = { ...input, desk: { ...input.desk!, dry: true } };
    expect(describeOutput(dry)).toEqual({ plan: { channels: 1, cause: null, tailSeconds: 0 }, mode: "dry", records: [] });
    expect(describeOutput(input).plan.channels).toBe(2);
  });

  it("matches the channel count of the written file", async () => {
    for (const mix of [MONO_MIX, PAN_MIX, roomMix("parlour")]) {
      const input = inputFor(mix);
      expect((await ok(input)).wav.channels).toBe(describeOutput(input).plan.channels);
    }
  });
});
