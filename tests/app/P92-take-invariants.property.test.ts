// Property 92: Every take keeps the song invariants.
// **Validates: Requirements 7.1, 7.2, 7.9, 7.10, 7.11, 7.12, 7.13, 8.4, 8.5, 8.6, 8.7**
import { DEFAULT_MIX } from "../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../src/app/audio/songEnds.js";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { FACTORY_PRESETS } from "../../src/app/audio/factoryPresets.js";
import { PROJECT_FORMAT, validateProject } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { scaleRows } from "../../src/app/audio/scale.js";
import { SCENE_SLOTS, isEmptyScene } from "../../src/app/audio/sceneModel.js";
import { BASS_RANGE, MELODY_RANGE, buildStarter } from "../../src/app/audio/starter.js";
import type { StarterInput } from "../../src/app/audio/starter.js";
import { starterChords, starterFormOf } from "../../src/app/audio/starterChords.js";
import { takePlan } from "../../src/app/audio/starterTake.js";
import { MAX_SECTIONS, MAX_TOTAL_BARS, totalBars } from "../../src/app/audio/songTimeline.js";
import type { Song } from "../../src/app/audio/songTimeline.js";
import { starterInputFull } from "./generators.js";

const C_MAJOR = { tonic: 0 as const, mode: "major" as const, cents: 0 };
const TAKES = fc.oneof(
  fc.integer({ min: 1, max: 40 }),
  fc.constantFrom(41, 64, 99, 100, 255, 1000, 4096, 9998, 9999),
);

function check(base: StarterInput, take: number): void {
  const input: StarterInput = { ...base, take };
  const s = buildStarter(input);
  const plan = takePlan(input, take);
  const form = plan === null ? starterFormOf(input.recordStyle) : plan.form;

  // 7.1, 7.2: the form of a Take above 1
  if (plan !== null) {
    if (input.recordStyle === "blues") expect(form).toBe("blues");
    else expect(["aaba", "verse-chorus"]).toContain(form);
  }

  // 7.12, 8.4: sections and bars, whole Bars from 1, non-empty Scenes
  expect(s.song.length).toBeLessThanOrEqual(24);
  expect(s.song.length).toBeLessThanOrEqual(MAX_SECTIONS);
  expect(totalBars(s.song)).toBeLessThanOrEqual(64);
  expect(totalBars(s.song)).toBeLessThanOrEqual(MAX_TOTAL_BARS);
  expect(s.scenes).toHaveLength(4);
  for (const sec of s.song) {
    expect(Number.isInteger(sec.bars)).toBe(true);
    expect(sec.bars).toBeGreaterThanOrEqual(1);
    const scene = s.scenes[sec.sceneIndex];
    expect(scene).toBeDefined();
    expect(isEmptyScene(scene as NonNullable<typeof scene>)).toBe(false);
    // 7.10, 8.5: no tempo of its own on any Section
    expect(Object.keys(sec).every((k) => ["sceneIndex", "bars", "chords", "overrides"].includes(k))).toBe(true);
    expect(JSON.stringify(sec)).not.toMatch(/tempo/i);
  }
  expect(JSON.stringify(s)).not.toMatch(/tempo/i);
  expect((totalBars(s.song) * 240) / input.tempo).toBeLessThan(600);

  // 7.1: blues Pairs are a 4-Bar Verse and an 8-Bar Chorus
  if (plan !== null && form === "blues") {
    for (const sec of s.song) {
      if (sec.sceneIndex === 1) expect(sec.bars).toBe(4);
      if (sec.sceneIndex === 2) expect(sec.bars).toBe(8);
    }
  }

  // 7.11, 8.4: one Chord per Bar, following the form's chord plan
  const bare: Song = s.song.map(({ sceneIndex, bars }) => ({ sceneIndex, bars }));
  const expected = starterChords(bare, form);
  s.song.forEach((sec, i) => {
    expect(sec.chords).toBeDefined();
    expect(sec.chords).toHaveLength(sec.bars);
    expect(sec.chords).toEqual(expected[i]);
  });

  // 7.9, 8.4, 8.5: notes in the Record_Key and in range, bass then melody
  const onScale = new Set(scaleRows(input.recordKey ?? C_MAJOR));
  const snap = input.recordKey === null ? "chromatic" : "scale";
  for (const scene of s.scenes) {
    expect(scene.parts.length).toBeLessThanOrEqual(4);
    scene.parts.forEach((part, idx) => {
      expect(part.snapMode).toBe(snap);
      expect(FACTORY_PRESETS.some((f) => f.id === part.patchId)).toBe(true);
      const range = idx === 0 ? BASS_RANGE : MELODY_RANGE;
      for (const n of part.notes) {
        expect(onScale.has(n.pitch)).toBe(true);
        expect(n.pitch).toBeGreaterThanOrEqual(range.min);
        expect(n.pitch).toBeLessThanOrEqual(range.max);
      }
    });
  }

  // 8.4, 8.7: Lanes, phrases, Pad slices and step cells refer to Lanes of the record only; greyed stay greyed
  const listed = new Map<string, boolean>();
  for (const st of input.stems) listed.set(st.kind, (listed.get(st.kind) ?? false) || st.greyed);
  const isLive = (k: string): boolean => (k === "original" ? listed.get(k) !== true : listed.has(k) && listed.get(k) === false);
  for (const scene of s.scenes) {
    for (const [kind, state] of Object.entries(scene.lanes)) {
      expect(kind === "original" || listed.has(kind)).toBe(true);
      if (!isLive(kind)) expect(state.mute).toBe(true);
    }
    if (scene.phrase !== null) expect(isLive(scene.phrase.kind)).toBe(true);
    for (const cell of scene.padSteps) {
      if (cell === null) continue;
      const bank = s.banks.find((b) => b.id === cell.bank);
      expect(bank).toBeDefined();
      expect((bank as NonNullable<typeof bank>).pads[cell.pad]).not.toBeNull();
    }
  }
  for (const bank of s.banks) {
    expect(bank.pads).toHaveLength(16);
    for (const pad of bank.pads) {
      if (pad === null) continue;
      expect(pad.slice.record).toBeUndefined(); // no Guest_Entry
      expect(pad.slice.lane !== "original" && isLive(pad.slice.lane)).toBe(true);
    }
  }

  // 8.6: serialized into a Project_File, it passes validateProject, with no Guest_Entry (8.4)
  const slots = Array.from({ length: SCENE_SLOTS }, (_, i) => s.scenes[i] ?? null);
  const file: ProjectFile = {
    format: PROJECT_FORMAT,
    schemaVersion: 5,
    recordId: "p92-record",
    tempo: input.tempo,
    banks: [...s.banks],
    scenes: slots,
    song: [...s.song],
    patches: [],
    guests: [],
    mix: DEFAULT_MIX,
    intro: DEFAULT_ENDS.intro,
    ending: DEFAULT_ENDS.ending,
  };
  const parsed = validateProject(JSON.parse(JSON.stringify(file)), "p92-record");
  expect(parsed.ok).toBe(true);
  expect(file.guests).toHaveLength(0);
}

describe("P92: Every take keeps the song invariants", () => {
  it("holds for Takes 1 to 40 and a few above, on any record input", () => {
    fc.assert(
      fc.property(starterInputFull(), TAKES, (base, take) => {
        check(base, take);
      }),
      { numRuns: 200 },
    );
  });

  it("holds for every Take 1 to 40 on one blues record and one record with no key", () => {
    const stems = [
      { kind: "voice", greyed: false },
      { kind: "band", greyed: false },
      { kind: "original", greyed: false },
      { kind: "instrument-cornet", greyed: true },
    ];
    const phrase = { start: 1, end: 3 };
    for (let take = 1; take <= 40; take++) {
      check({ recordKey: { tonic: 7, mode: "major", cents: 0 }, tempo: 92, phrase, stems, recordStyle: "blues" }, take);
      check({ recordKey: null, tempo: 60, phrase: null, stems: [{ kind: "original", greyed: true }] }, take);
    }
  });
});
