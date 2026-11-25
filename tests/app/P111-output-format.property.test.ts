// Property 111: Output channel count and length follow the Mix (mixing-desk task 4.4).
// Stand-in contexts only. The expectation is worked out here from the Mix alone; outputPlan is not called to compute it.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { DeskMix, MixTrackId } from "../../src/app/audio/deskModel.js";
import { roomTailSeconds } from "../../src/app/audio/roomImpulse.js";
import { emptyScene } from "../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../src/app/audio/sceneModel.js";
import { BOUNCE_SAMPLE_RATE, bounce, describeOutput } from "../../src/app/engine/bounce.js";
import type { BounceInput } from "../../src/app/engine/bounce.js";
import { deskMixFor } from "./desk-generators.js";
import { depsWithCalls, parseWav } from "./engine/deskBounceHelpers.js";
import { StandInBuffer } from "./engine/standInAudio.js";

const IDS: MixTrackId[] = ["lane:voice", "lane:band", "drums"];
const SONG_SECONDS = 2; // one bar at 120 bpm

function tone(seconds: number, hz: number): AudioBuffer {
  const data = new Float32Array(Math.round(seconds * BOUNCE_SAMPLE_RATE));
  for (let i = 0; i < data.length; i++) data[i] = 0.3 * Math.sin((2 * Math.PI * hz * i) / BOUNCE_SAMPLE_RATE);
  return new StandInBuffer(1, data.length, BOUNCE_SAMPLE_RATE, [data]) as unknown as AudioBuffer;
}

function scenes(): SceneSlot[] {
  const scene = emptyScene("A");
  const pattern = scene.pattern.map((row) => [...row]);
  for (const s of [0, 4, 8, 12]) (pattern[0] as boolean[])[s] = true;
  return [{ ...scene, pattern }, null, null, null, null, null, null, null];
}

const STEMS = new Map([["voice", tone(2, 220)], ["band", tone(2, 330)]]);

function inputFor(mix: DeskMix): BounceInput {
  return {
    target: { kind: "song" },
    song: [{ sceneIndex: 0, bars: 1 }],
    scenes: scenes(),
    tempo: 120,
    key: null,
    resolvePatch: () => null,
    stems: STEMS,
    laneRates: new Map(),
    credits: {
      title: "Fixture Title",
      artist: "Fixture Artist",
      date: "1925",
      players: ["First Player"],
      archiveCredit: { text: "UCSB DAHR", url: "https://adp.library.ucsb.edu/" },
    },
    desk: { mix, ids: IDS },
  };
}

interface Expected {
  stereo: boolean;
  tail: boolean;
}

/** Worked out from the Mix alone, by the wording of Requirements 2, 3 and 7. */
function expectedFor(mix: DeskMix): Expected {
  const entry = (id: MixTrackId) => mix.strips.find((s) => s.id === id) ?? { level: 0, pan: 0, send: 0, mute: false, solo: false };
  const strips = IDS.map(entry);
  const anySolo = strips.some((s) => s.solo);
  const audible = strips.filter((s) => !s.mute && s.level !== Number.NEGATIVE_INFINITY && (!anySolo || s.solo));
  const tail = mix.room !== "off" && audible.some((s) => s.send > 0);
  const panned = audible.some((s) => s.pan !== 0);
  return { stereo: panned || tail, tail };
}

describe("Property 111: output channel count and length follow the Mix", () => {
  it("channels, length and the dialog's count agree with the Mix", async () => {
    await fc.assert(
      fc.asyncProperty(deskMixFor(IDS), async (mix) => {
        const want = expectedFor(mix);
        const input = inputFor(mix);
        const r = await bounce(input, depsWithCalls([]), { onProgress: () => undefined });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const wav = parseWav(r.wav);
        const songFrames = SONG_SECONDS * BOUNCE_SAMPLE_RATE;
        const frames = want.tail ? Math.ceil((SONG_SECONDS + roomTailSeconds(mix.room as "parlour")) * BOUNCE_SAMPLE_RATE) : songFrames;
        expect(wav.channels).toBe(want.stereo ? 2 : 1);
        expect(wav.frames).toBe(frames);
        expect(describeOutput(input).plan.channels).toBe(wav.channels);
      }),
      { numRuns: 100 },
    );
  }, 600_000);

  it("is mono and Song-length for the default Mix and stereo with a tail for a Room send", async () => {
    const dry = await bounce(inputFor({ strips: [], master: 0, room: "off" }), depsWithCalls([]), { onProgress: () => undefined });
    if (!dry.ok) throw new Error(dry.message);
    expect(parseWav(dry.wav)).toMatchObject({ channels: 1, frames: SONG_SECONDS * BOUNCE_SAMPLE_RATE });
    const wet = await bounce(
      inputFor({ strips: [{ id: "lane:voice", level: 0, pan: 0, send: 40, mute: false, solo: false }], master: 0, room: "parlour" }),
      depsWithCalls([]),
      { onProgress: () => undefined },
    );
    if (!wet.ok) throw new Error(wet.message);
    expect(parseWav(wet.wav)).toMatchObject({
      channels: 2,
      frames: Math.ceil((SONG_SECONDS + roomTailSeconds("parlour")) * BOUNCE_SAMPLE_RATE),
    });
  });

  it("does not count a muted, silenced or solo-excluded strip", () => {
    const strip = (id: MixTrackId, o: object) => ({ id, level: 0, pan: 60, send: 0, mute: false, solo: false, ...o });
    expect(describeOutput(inputFor({ strips: [strip("drums", { mute: true })], master: 0, room: "off" })).plan.channels).toBe(1);
    expect(describeOutput(inputFor({ strips: [strip("drums", { level: Number.NEGATIVE_INFINITY })], master: 0, room: "off" })).plan.channels).toBe(1);
    expect(
      describeOutput(inputFor({ strips: [strip("drums", {}), strip("lane:band", { pan: 0, solo: true })], master: 0, room: "off" })).plan.channels,
    ).toBe(1);
  });
});
