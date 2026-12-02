import { describe, it, expect } from "vitest";
import {
  STARTER_DRUMS_LEVEL,
  STARTER_SCENE_NAMES,
  buildStarter,
} from "../../../src/app/audio/starter";
import type { StarterInput, StarterLaneInput } from "../../../src/app/audio/starter";
import { parseRecordKey } from "../../../src/app/audio/recordKey";
import { stripOf } from "../../../src/app/audio/deskModel";
import type { Pattern } from "../../../src/app/audio/grid";

/** Beats every `interval` seconds, `count` of them, from 0.25 s. */
const beatsAt = (count: number, interval: number): number[] => Array.from({ length: count }, (_, i) => 0.25 + i * interval);

const lane = (kind: string, count: number, interval = 0.5, greyed = false): StarterLaneInput => ({
  kind,
  greyed,
  beats: beatsAt(count, interval),
  durationSeconds: 0.25 + count * interval + 0.5,
  slices: null,
});

// Shaped like the Check_Record (columbia-14093-d-down-home-blues): 120 bpm beats on every lane.
const CHECK: StarterInput = {
  recordKey: parseRecordKey("C minor -18c"),
  tempo: 96,
  phrase: { start: 4.5, end: 7.25 },
  recordId: "columbia-14093-d-down-home-blues",
  stems: [
    { kind: "voice", greyed: false, tempoBpm: 120 },
    { kind: "band", greyed: false, tempoBpm: 120 },
    { kind: "instrument-cornet", greyed: false, tempoBpm: 120 },
    { kind: "instrument-piano", greyed: false, tempoBpm: 120 },
    { kind: "instrument-tuba", greyed: true, tempoBpm: 120 },
    { kind: "original", greyed: false, tempoBpm: 120 },
  ],
  lanes: [
    lane("voice", 200),
    lane("band", 200),
    lane("instrument-cornet", 200),
    lane("instrument-piano", 200),
    lane("instrument-tuba", 200, 0.5, true),
    lane("original", 200),
  ],
};

const hits = (p: Pattern): number => p.flat().filter(Boolean).length;

describe("buildStarter on the Check_Record", () => {
  const st = buildStarter(CHECK);
  const [intro, verse, chorus, brk] = st.scenes;

  it("is built from the Beat_Map, not the fallback", () => {
    expect(st.fallback).toBe(false);
  });

  it("has four Scenes in order, named as quoted", () => {
    expect(st.scenes.map((s) => s.name)).toEqual(["Intro", "Verse", "Chorus", "Break"]);
    expect(STARTER_SCENE_NAMES).toEqual(["Intro", "Verse", "Chorus", "Break"]);
  });

  it("has six Sections in the form Intro, Verse, Chorus, Break, Verse, Chorus", () => {
    expect(st.song).toHaveLength(6);
    expect(st.song.map((s) => s.sceneIndex)).toEqual([0, 1, 2, 3, 1, 2]);
    for (const s of st.song) expect(s.bars).toBeGreaterThan(0);
  });

  it("carries a Session_Tempo in 60..180", () => {
    expect(st.tempo).toBeGreaterThanOrEqual(60);
    expect(st.tempo).toBeLessThanOrEqual(180);
  });

  it("puts the drums strip at or below STARTER_DRUMS_LEVEL", () => {
    expect(stripOf(st.mix, "drums").level).toBeLessThanOrEqual(STARTER_DRUMS_LEVEL);
  });

  it("writes no synth parts, no patches and no chords", () => {
    for (const s of st.scenes) expect(s.parts).toEqual([]);
    expect(st.patches).toEqual([]);
    for (const s of st.song) expect(s.chords ?? []).toEqual([]);
  });

  it("gives Intro and Break an empty drum pattern and Verse and Chorus some hits", () => {
    expect(hits(intro!.pattern)).toBe(0);
    expect(hits(brk!.pattern)).toBe(0);
    expect(hits(verse!.pattern)).toBeGreaterThan(0);
    expect(hits(chorus!.pattern)).toBeGreaterThanOrEqual(hits(verse!.pattern));
  });

  it("cuts every Scene's phrase from the Beat_Lane (the band)", () => {
    for (const s of st.scenes) {
      expect(s.phrase?.kind).toBe("band");
      expect(s.phrase!.end).toBeGreaterThan(s.phrase!.start);
    }
  });

  it("mutes the voice in Intro and Break, and plays it in Verse and Chorus", () => {
    expect(intro!.lanes["voice"]?.mute).toBe(true);
    expect(brk!.lanes["voice"]?.mute).toBe(true);
    expect(verse!.lanes["voice"]?.mute).toBe(false);
    expect(chorus!.lanes["voice"]?.mute).toBe(false);
  });

  it("leaves the greyed lane greyed (never written to any Scene)", () => {
    for (const s of st.scenes) expect(s.lanes["instrument-tuba"]).toBeUndefined();
  });
});

describe("buildStarter fallback", () => {
  it("with no usable Beat_Map is a fallback with no drums and the default mix", () => {
    const st = buildStarter({ ...CHECK, lanes: CHECK.lanes!.map((l) => ({ ...l, beats: undefined })) });
    expect(st.fallback).toBe(true);
    expect(st.scenes).toHaveLength(4);
    expect(st.song).toHaveLength(6);
    expect(st.mix.strips).toEqual([]);
    for (const s of st.scenes) expect(hits(s.pattern)).toBe(0);
    for (const s of st.scenes) expect(s.parts).toEqual([]);
  });

  it("with no lanes at all uses the median stem tempoBpm", () => {
    const st = buildStarter({ ...CHECK, lanes: undefined });
    expect(st.fallback).toBe(true);
    expect(st.tempo).toBe(120);
  });

  it("with no stem tempoBpm uses the input tempo", () => {
    const st = buildStarter({
      ...CHECK,
      lanes: undefined,
      tempo: 96,
      stems: CHECK.stems.map(({ kind, greyed }) => ({ kind, greyed })),
    });
    expect(st.fallback).toBe(true);
    expect(st.tempo).toBe(96);
  });

  it("routes a 20-beat record to the fallback", () => {
    const st = buildStarter({ ...CHECK, lanes: CHECK.lanes!.map((l) => ({ ...l, beats: beatsAt(20, 0.5) })) });
    expect(st.fallback).toBe(true);
  });
});

describe("buildStarter edge inputs", () => {
  it("with a greyed voice leaves the voice lane out of every Scene", () => {
    const st = buildStarter({
      ...CHECK,
      stems: CHECK.stems.map((s) => (s.kind === "voice" ? { ...s, greyed: true } : s)),
      lanes: CHECK.lanes!.map((l) => (l.kind === "voice" ? { ...l, greyed: true } : l)),
    });
    expect(st.fallback).toBe(false);
    expect(st.scenes[0]!.lanes["voice"]).toBeUndefined();
  });

  it("with only the reference lane cuts the phrase from the reference", () => {
    const st = buildStarter({
      ...CHECK,
      stems: [{ kind: "original", greyed: false, tempoBpm: 120 }],
      lanes: [lane("original", 200)],
    });
    expect(st.fallback).toBe(false);
    expect(st.scenes[0]!.phrase?.kind).toBe("original");
  });
});
