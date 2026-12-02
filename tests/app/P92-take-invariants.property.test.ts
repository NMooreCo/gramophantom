// Property 92: Every take keeps the song invariants (better-songs R7 and R9: no synth, light drums, whole sections).
// **Validates: Requirements 4.1, 4.2, 4.3, 5.1, 5.2, 7.1, 7.7, 9.1**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { DEFAULT_MIX } from "../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../src/app/audio/songEnds.js";
import { DRUM_VOICES } from "../../src/app/audio/grid.js";
import { PROJECT_FORMAT, validateProject } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { SCENE_SLOTS, isEmptyScene } from "../../src/app/audio/sceneModel.js";
import { buildStarter } from "../../src/app/audio/starter.js";
import type { StarterInput } from "../../src/app/audio/starter.js";
import { MAX_SECTIONS, MAX_TOTAL_BARS, totalBars } from "../../src/app/audio/songTimeline.js";
import { starterInputLongRecord, starterInputNoBeatMap, starterInputWithBeatMap } from "./generators.js";
const TAKES = fc.oneof(fc.integer({ min: 1, max: 40 }), fc.constantFrom(41, 99, 100, 4096, 9999));
const ALLOWED: Record<string, readonly number[]> = { kick: [0, 8, 10], snare: [4, 12], "closed-hat": [0, 2, 4, 6, 8, 10, 12, 14] };
function check(base: StarterInput, take: number): void {
  const input: StarterInput = { ...base, take };
  const s = buildStarter(input);
  // No synth part, patch or chords
  expect(s.patches).toEqual([]);
  expect(s.scenes).toHaveLength(4);
  for (const sc of s.scenes) expect(sc.parts).toHaveLength(0);
  for (const sec of s.song) expect("chords" in sec).toBe(false);
  // Whole sections within the Song's limits, non-empty Scenes, no tempo of their own
  expect(s.song.length).toBeLessThanOrEqual(MAX_SECTIONS);
  expect(totalBars(s.song)).toBeLessThanOrEqual(MAX_TOTAL_BARS);
  for (const sec of s.song) {
    expect(Number.isInteger(sec.bars)).toBe(true);
    expect(sec.bars).toBeGreaterThanOrEqual(1);
    const scene = s.scenes[sec.sceneIndex];
    expect(scene).toBeDefined();
    expect(isEmptyScene(scene as NonNullable<typeof scene>)).toBe(false);
  }
  expect(JSON.stringify(s.song)).not.toMatch(/tempo/i);
  // Light drums: Intro and Break empty; Verse and Chorus follow the Light_Kit
  for (const i of [0, 3]) expect((s.scenes[i] as NonNullable<(typeof s.scenes)[number]>).pattern.flat().some(Boolean)).toBe(false);
  for (const i of [1, 2]) {
    const pattern = (s.scenes[i] as NonNullable<(typeof s.scenes)[number]>).pattern;
    DRUM_VOICES.forEach((voice, v) => {
      (pattern[v] as boolean[]).forEach((on, step) => {
        if (!on) return;
        const ok = ALLOWED[voice];
        expect(ok?.includes(step) ?? false).toBe(true);
        if (voice === "kick" && step === 10) expect(i).toBe(2);
      });
    });
  }
  // Lanes refer to Lanes of the record only; greyed stay out
  const listed = new Map<string, boolean>();
  for (const st of input.stems) listed.set(st.kind, (listed.get(st.kind) ?? false) || st.greyed);
  for (const sc of s.scenes) {
    for (const [kind, state] of Object.entries(sc.lanes)) {
      expect(kind === "original" || listed.has(kind)).toBe(true);
      if (kind !== "original" && listed.get(kind) === true) expect(state.mute).toBe(true);
    }
    for (const cell of sc.padSteps) {
      if (cell === null) continue;
      const bank = s.banks.find((b) => b.id === cell.bank);
      expect((bank as NonNullable<typeof bank>).pads[cell.pad]).not.toBeNull();
    }
  }
  for (const bank of s.banks) expect(bank.pads).toHaveLength(16);
  // Serialises into a valid Project_File with no Guest_Entry
  const file: ProjectFile = {
    format: PROJECT_FORMAT,
    schemaVersion: 5,
    recordId: "p92-record",
    tempo: s.tempo,
    banks: [...s.banks],
    scenes: Array.from({ length: SCENE_SLOTS }, (_, i) => s.scenes[i] ?? null),
    song: [...s.song],
    patches: [],
    guests: [],
    mix: s.mix ?? DEFAULT_MIX,
    intro: DEFAULT_ENDS.intro,
    ending: DEFAULT_ENDS.ending,
  };
  expect(validateProject(JSON.parse(JSON.stringify(file)), "p92-record").ok).toBe(true);
}
describe("P92: Every take keeps the song invariants", () => {
  it("holds for Takes 1 to 40 and a few above, with and without a Beat_Map", () => {
    fc.assert(
      fc.property(fc.oneof(starterInputWithBeatMap(), starterInputLongRecord(), starterInputNoBeatMap()), TAKES, (base, take) => {
        check(base, take);
      }),
      { numRuns: 200 },
    );
  });
});
