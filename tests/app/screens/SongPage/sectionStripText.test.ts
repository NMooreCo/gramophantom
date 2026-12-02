import { describe, it, expect } from "vitest";
import { sectionStripCells } from "../../../../src/app/screens/SongPage/sectionStripText";
import { initialProject } from "../../../../src/app/lib/projectState";
import { emptyScene, SCENE_SLOTS } from "../../../../src/app/audio/sceneModel";
import type { Scene, LaneSceneState } from "../../../../src/app/audio/sceneModel";
import type { ProjectFile } from "../../../../src/app/audio/projectSchema";
import type { Section } from "../../../../src/app/audio/songTimeline";
import { buildStarter } from "../../../../src/app/audio/starter";
import type { StarterInput } from "../../../../src/app/audio/starter";
import { parseRecordKey } from "../../../../src/app/audio/recordKey";

const lane = (over: Partial<LaneSceneState> = {}): LaneSceneState => ({ mute: false, solo: false, locked: false, ...over });

function sceneWith(name: string, lanes: Record<string, LaneSceneState>, drums = false): Scene {
  const s = emptyScene(name);
  const pattern = drums
    ? s.pattern.map((row, r) => (r === 0 ? row.map((v, i) => (i === 0 ? true : v)) : row))
    : s.pattern;
  return { ...s, lanes, pattern };
}

function projectOf(scenes: (Scene | null)[], song: Section[]): ProjectFile {
  const slots = [...scenes];
  while (slots.length < SCENE_SLOTS) slots.push(null);
  return { ...initialProject("rec", 100), scenes: slots, song };
}

const one = (scene: Scene, section: Partial<Section> = {}) =>
  sectionStripCells(projectOf([scene], [{ sceneIndex: 0, bars: 4, ...section }]))[0]!;

describe("sectionStripCells", () => {
  it("returns no cells for an empty song", () => {
    expect(sectionStripCells(initialProject("rec", 100))).toEqual([]);
  });

  it("numbers sections from 1 and names the Scene", () => {
    const p = projectOf([emptyScene("Verse"), emptyScene("Chorus")], [
      { sceneIndex: 1, bars: 4 },
      { sceneIndex: 0, bars: 4 },
    ]);
    const cells = sectionStripCells(p);
    expect(cells.map((c) => [c.number, c.sceneName])).toEqual([[1, "Chorus"], [2, "Verse"]]);
    expect(cells.every((c) => !c.missingScene)).toBe(true);
  });

  it('writes "1 bar" and "8 bars"', () => {
    expect(one(emptyScene("A"), { bars: 1 }).barsText).toBe("1 bar");
    expect(one(emptyScene("A"), { bars: 8 }).barsText).toBe("8 bars");
  });

  it("lists the spirits that sound, by Stem_Kind label", () => {
    const c = one(sceneWith("A", { voice: lane(), band: lane(), "instrument-cornet": lane() }));
    expect(c.spirits).toEqual(["voice", "band", "cornet"]);
  });

  it("leaves out muted lanes", () => {
    const c = one(sceneWith("A", { voice: lane({ mute: true }), band: lane() }));
    expect(c.spirits).toEqual(["band"]);
  });

  it("with a soloed lane, only solo lanes sound", () => {
    const c = one(sceneWith("A", { voice: lane(), band: lane({ solo: true }), "instrument-piano": lane() }));
    expect(c.spirits).toEqual(["band"]);
  });

  it("drops lanes named in the Section's trackMutes as lane:<kind>", () => {
    const c = one(sceneWith("A", { voice: lane(), band: lane() }), { overrides: { trackMutes: ["lane:voice"] } });
    expect(c.spirits).toEqual(["band"]);
  });

  it("shows drums when the Scene has hits", () => {
    expect(one(sceneWith("A", {}, true)).hasDrums).toBe(true);
    expect(one(sceneWith("A", {}, false)).hasDrums).toBe(false);
  });

  it("hides drums for drumsOff", () => {
    expect(one(sceneWith("A", {}, true), { overrides: { drumsOff: true } }).hasDrums).toBe(false);
  });

  it('hides drums when trackMutes holds "drums"', () => {
    expect(one(sceneWith("A", {}, true), { overrides: { trackMutes: ["drums"] } }).hasDrums).toBe(false);
  });

  it("marks an empty Scene slot as missing", () => {
    const p = projectOf([emptyScene("A")], [{ sceneIndex: 3, bars: 4 }]);
    const c = sectionStripCells(p)[0]!;
    expect(c.missingScene).toBe(true);
    expect(c.sceneName).toBe("");
    expect(c.spirits).toEqual([]);
    expect(c.hasDrums).toBe(false);
  });

  it("marks an out-of-range Scene index as missing", () => {
    for (const sceneIndex of [SCENE_SLOTS, 99, -1]) {
      const c = sectionStripCells(projectOf([emptyScene("A")], [{ sceneIndex, bars: 2 }]))[0]!;
      expect(c.missingScene).toBe(true);
      expect(c.barsText).toBe("2 bars");
    }
  });

  it('never names "original"', () => {
    const c = one(sceneWith("A", { original: lane(), voice: lane() }));
    expect(c.spirits).toEqual(["voice"]);
    const solo = one(sceneWith("A", { original: lane({ solo: true }), voice: lane() }));
    expect(JSON.stringify(solo)).not.toContain("original");
  });
});

describe("sectionStripCells on a starter Project", () => {
  const beats = Array.from({ length: 200 }, (_, i) => 0.25 + i * 0.5);
  const lanes = ["voice", "band", "instrument-piano", "original"].map((kind) => ({
    kind,
    greyed: false,
    beats,
    durationSeconds: 101,
    slices: null,
  }));
  const input: StarterInput = {
    recordKey: parseRecordKey("C minor -18c"),
    tempo: 96,
    phrase: { start: 4.5, end: 7.25 },
    recordId: "rec",
    stems: lanes.map((l) => ({ kind: l.kind, greyed: false, tempoBpm: 120 })),
    lanes,
  };
  const st = buildStarter(input);
  const project: ProjectFile = projectOf([...st.scenes], [...st.song]);
  const cells = sectionStripCells(project);

  it("has one cell per Section, none missing", () => {
    expect(cells).toHaveLength(st.song.length);
    expect(cells.map((c) => c.number)).toEqual(st.song.map((_, i) => i + 1));
    expect(cells.every((c) => !c.missingScene)).toBe(true);
  });

  it("names Scenes and bars from the starter and never names the original", () => {
    cells.forEach((c, i) => {
      expect(c.sceneName).toBe(st.scenes[st.song[i]!.sceneIndex]!.name);
      expect(c.barsText).toBe(`${st.song[i]!.bars} ${st.song[i]!.bars === 1 ? "bar" : "bars"}`);
      expect(c.spirits).not.toContain("original");
    });
  });
});
