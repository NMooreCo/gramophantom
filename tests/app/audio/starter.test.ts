import { describe, it, expect } from "vitest";
import {
  BASS_RANGE,
  MELODY_RANGE,
  STARTER_SCENE_NAMES,
  STARTER_SECTIONS,
  buildStarter,
} from "../../../src/app/audio/starter";
import type { StarterInput } from "../../../src/app/audio/starter";
import { parseRecordKey } from "../../../src/app/audio/recordKey";
import { chordLabel } from "../../../src/app/audio/chords";
import type { Pattern } from "../../../src/app/audio/grid";

// Shaped like the Check_Record (columbia-14093-d-down-home-blues).
const CHECK: StarterInput = {
  recordKey: parseRecordKey("C minor -18c"),
  tempo: 96,
  phrase: { start: 4.5, end: 7.25 },
  stems: [
    { kind: "voice", greyed: false },
    { kind: "band", greyed: false },
    { kind: "instrument-cornet", greyed: false },
    { kind: "instrument-piano", greyed: false },
    { kind: "instrument-tuba", greyed: true },
    { kind: "original", greyed: false },
  ],
};

const hits = (p: Pattern): number => p.flat().filter(Boolean).length;
const hitSet = (p: Pattern): Set<string> => {
  const s = new Set<string>();
  p.forEach((row, v) => row.forEach((on, i) => on && s.add(`${v}:${i}`)));
  return s;
};

describe("buildStarter on the Check_Record", () => {
  const st = buildStarter(CHECK);
  const [intro, verse, chorus, brk] = st.scenes;

  it("has four Scenes in order, named as quoted", () => {
    expect(st.scenes.map((s) => s.name)).toEqual(["Intro", "Verse", "Chorus", "Break"]);
    expect(STARTER_SCENE_NAMES).toEqual(["Intro", "Verse", "Chorus", "Break"]);
    expect(st.noKey).toBe(false);
  });

  it("has six Sections of 20 Bars", () => {
    expect(st.song.map((s) => [s.sceneIndex, s.bars])).toEqual(STARTER_SECTIONS.map((s) => [...s]));
    expect(st.song).toHaveLength(6);
    expect(st.song.reduce((n, s) => n + s.bars, 0)).toBe(20);
  });

  it("raises drum hits from Intro to Verse to Chorus, Chorus a superset of Verse", () => {
    expect(hits(intro!.pattern)).toBeLessThan(hits(verse!.pattern));
    expect(hits(verse!.pattern)).toBeLessThan(hits(chorus!.pattern));
    const c = hitSet(chorus!.pattern);
    for (const h of hitSet(verse!.pattern)) expect(c.has(h)).toBe(true);
  });

  it("Intro plays the phrase pads on at least 2 steps", () => {
    expect(intro!.padSteps.filter((p) => p !== null).length).toBeGreaterThanOrEqual(2);
    expect(intro!.phrase?.kind).toBe("voice");
  });

  it("Verse unmutes the band and has one bass part; Chorus adds a melody", () => {
    expect(verse!.lanes["band"]?.mute).toBe(false);
    expect(verse!.parts).toHaveLength(1);
    expect(chorus!.parts).toHaveLength(2);
    expect(chorus!.parts[0]).toEqual(verse!.parts[0]);
    expect(chorus!.parts[1]!.patchId).toMatch(/^(theremin|music-box)/);
  });

  it("Break mutes every stem, plays the original, and has no drums, pads or parts", () => {
    for (const k of ["voice", "band", "instrument-cornet", "instrument-piano"]) {
      expect(brk!.lanes[k]?.mute).toBe(true);
    }
    expect(brk!.lanes["original"]?.mute).toBe(false);
    expect(hits(brk!.pattern)).toBe(0);
    expect(brk!.padSteps.every((p) => p === null)).toBe(true);
    expect(brk!.parts).toHaveLength(0);
  });

  it("keeps bass and melody notes in their ranges", () => {
    for (const n of verse!.parts[0]!.notes) {
      expect(n.pitch).toBeGreaterThanOrEqual(BASS_RANGE.min);
      expect(n.pitch).toBeLessThanOrEqual(BASS_RANGE.max);
    }
    for (const n of chorus!.parts[1]!.notes) {
      expect(n.pitch).toBeGreaterThanOrEqual(MELODY_RANGE.min);
      expect(n.pitch).toBeLessThanOrEqual(MELODY_RANGE.max);
    }
    expect(st.patches.length).toBe(2);
  });

  it("leaves the greyed lane greyed (never written to any Scene)", () => {
    for (const s of st.scenes) expect(s.lanes["instrument-tuba"]).toBeUndefined();
  });

  it("uses snap mode scale with a key", () => {
    expect(verse!.parts[0]!.snapMode).toBe("scale");
  });
});

describe("buildStarter edge inputs", () => {
  it("with no key is chromatic, flags noKey, and stays in range", () => {
    const st = buildStarter({ ...CHECK, recordKey: null });
    expect(st.noKey).toBe(true);
    const parts = st.scenes[2]!.parts;
    expect(parts.every((p) => p.snapMode === "chromatic")).toBe(true);
    for (const n of parts[0]!.notes) expect(n.pitch).toBeLessThanOrEqual(BASS_RANGE.max);
    for (const n of parts[1]!.notes) expect(n.pitch).toBeGreaterThanOrEqual(MELODY_RANGE.min);
  });

  it("with no voice puts the phrase on the band", () => {
    const st = buildStarter({ ...CHECK, stems: CHECK.stems.filter((s) => s.kind !== "voice") });
    expect(st.scenes[0]!.phrase?.kind).toBe("band");
  });

  it("with a greyed voice puts the phrase on the band", () => {
    const st = buildStarter({
      ...CHECK,
      stems: CHECK.stems.map((s) => (s.kind === "voice" ? { ...s, greyed: true } : s)),
    });
    expect(st.scenes[0]!.phrase?.kind).toBe("band");
    expect(st.scenes[0]!.lanes["voice"]).toBeUndefined();
  });

  it("with no voice and no band puts the phrase on the reference", () => {
    const st = buildStarter({ ...CHECK, stems: [{ kind: "original", greyed: false }] });
    expect(st.scenes[0]!.phrase?.kind).toBe("original");
  });
});

describe("first-visit: the starter's chords", () => {
  const names = (style: string | undefined) =>
    buildStarter({ ...CHECK, recordStyle: style })
      .song.filter((s) => s.sceneIndex === 1 || s.sceneIndex === 2)
      .flatMap((s) => (s.chords ?? []).map((c) => chordLabel(c, CHECK.recordKey).name));

  it("shows the 12-bar blues in C minor across the Verse and Chorus (R2.13)", () => {
    const run = names("blues");
    // 1 1 1 1 4 4 1 1 V7 4 1 V7, then the run starts again at bar 1 for the second Verse and Chorus
    expect(run.slice(0, 12)).toEqual(["Cm", "Cm", "Cm", "Cm", "Fm", "Fm", "Cm", "Cm", "G7", "Fm", "Cm", "G7"]);
    expect(run).toHaveLength(24); // two whole cycles: Verse 4 + Chorus 8, twice
    expect(run.slice(12)).toEqual(run.slice(0, 12)); // the second cycle starts again at bar 1
    expect(buildStarter({ ...CHECK, recordStyle: "blues" }).song.map((s) => s.bars)).toEqual([2, 4, 8, 2, 4, 8]);
  });
  it("keeps Intro and Break on the tonic", () => {
    const st = buildStarter({ ...CHECK, recordStyle: "blues" });
    for (const s of st.song) if (s.sceneIndex === 0 || s.sceneIndex === 3) expect(new Set(s.chords)).toEqual(new Set(["1"]));
  });
  it("hot-jazz, old-time and a missing crate use the verse-and-chorus progression", () => {
    const base = names(undefined);
    expect(names("hot-jazz")).toEqual(base);
    expect(names("old-time")).toEqual(base);
  });
  it("every starter bass part follows the chords, Upright or Sampler (R2.12)", () => {
    const seen = new Set<string>();
    for (let tempo = 60; tempo < 180; tempo += 3) {
      const st = buildStarter({ ...CHECK, tempo });
      for (const scene of st.scenes)
        for (const part of scene.parts) {
          seen.add(part.patchId);
          if (part.patchId.includes("bass") || part.patchId.includes("sampler")) expect(part.followChords).toBe(true);
        }
    }
    expect(seen.has("sampler-candle-stub") && seen.has("upright-bass-cellar-floor")).toBe(true);
  });
});
