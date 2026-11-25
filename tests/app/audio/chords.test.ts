// the-program R16.8, R16.9, R17.5, R17.10: chord names, the no-key key, and following the chords.
import { describe, expect, it } from "vitest";
import { chordLabel, followNote, resizeChords } from "../../../src/app/audio/chords.js";
import { scheduleSong } from "../../../src/app/audio/bounceSchedule.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import { resizeSection } from "../../../src/app/audio/songTimeline.js";

const cMinor = { tonic: 0 as const, mode: "minor" as const, cents: 0 };
const cMajor = { tonic: 0 as const, mode: "major" as const, cents: 0 };

describe("chord names", () => {
  it("names C minor's chords Cm, Fm, G7 and C major's C, F, G7", () => {
    expect(["1", "4", "V7"].map((c) => chordLabel(c as "1", cMinor).name)).toEqual(["Cm", "Fm", "G7"]);
    expect(["1", "4", "V7"].map((c) => chordLabel(c as "1", cMajor).name)).toEqual(["C", "F", "G7"]);
    expect(chordLabel("7", cMajor)).toEqual({ name: "Bdim", degree: "vii°" });
    expect(chordLabel("3", cMinor)).toEqual({ name: "D#", degree: "III" });
    expect(chordLabel("4", null).name).toBe("F");
  });
  it("resizing keeps the last chord for new Bars and drops removed ones", () => {
    expect(resizeChords(["1", "4"], 4)).toEqual(["1", "4", "4", "4"]);
    expect(resizeChords(["1", "4", "V7"], 1)).toEqual(["1"]);
    expect(resizeChords(undefined, 3)).toBeUndefined();
    const r = resizeSection([{ sceneIndex: 0, bars: 2, chords: ["1", "5"] }], 0, 3);
    expect(r.ok && r.song[0]?.chords).toEqual(["1", "5", "5"]);
  });
});

describe("following the chords", () => {
  const bass = { followChords: true, snapMode: "scale" as const };
  it("a part with Follow_Chords off, or no Chords, plays as written", () => {
    expect(followNote({ snapMode: "scale" }, { pitch: 36, length: 20 }, 0, ["4", "4"], cMajor)).toEqual({ pitch: 36, length: 20 });
    expect(followNote(bass, { pitch: 36, length: 20 }, 0, null, cMajor)).toEqual({ pitch: 36, length: 20 });
  });
  it("shifts by scale steps and ends a held note at the Bar line where the chord changes", () => {
    expect(followNote(bass, { pitch: 36, length: 20 }, 0, ["1", "4"], cMajor)).toEqual({ pitch: 36, length: 16 });
    expect(followNote(bass, { pitch: 36, length: 4 }, 16, ["1", "4"], cMajor)).toEqual({ pitch: 41, length: 4 });
    expect(followNote(bass, { pitch: 36, length: 20 }, 0, ["4", "4"], cMajor)).toEqual({ pitch: 41, length: 20 });
  });
  it("a song with no Chords schedules exactly as before (R17.10)", () => {
    const part = { patchId: "p", volume: 80, mute: false, snapMode: "scale" as const, bars: 1 as const, notes: [{ pitch: 36, step: 0, length: 8, velocity: 90 }], followChords: true };
    const scenes = [{ ...emptyScene("A"), parts: [part] }];
    const before = scheduleSong([{ sceneIndex: 0, bars: 2 }], scenes, 120);
    const withKey = scheduleSong([{ sceneIndex: 0, bars: 2 }], scenes, 120, { key: cMajor });
    expect(withKey).toEqual(before);
    const chorded = scheduleSong([{ sceneIndex: 0, bars: 2, chords: ["1", "5"] }], scenes, 120, { key: cMajor });
    expect(chorded.events.filter((e) => e.kind === "synth").map((e) => (e.kind === "synth" ? e.pitch : 0))).toEqual([36, 43]);
  });
});
