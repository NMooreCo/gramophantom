// Property P45: Starter arrangement is deterministic, within limits, with no synth or chords
// (spec: song-builder task 21.3; updated by better-songs task 11.1, Requirement 10).
// **Validates: Requirements 19.4, 19.7, 19.8, 19.9, 19.10, 19.11**
// **Validates (better-songs): Requirements 1.1, 4.1, 4.2, 4.3, 7.7, 10.1**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isEmptyScene, validateScene } from "../../src/app/audio/sceneModel.js";
import { buildStarter } from "../../src/app/audio/starter.js";
import type { StarterInput } from "../../src/app/audio/starter.js";
import { MAX_SECTIONS, MAX_TOTAL_BARS, totalBars } from "../../src/app/audio/songTimeline.js";
import { starterInput, starterInputFull, starterInputWithBeatMap } from "./generators.js";

const BOUNCE_LIMIT_SECONDS = 600;

function check(input: StarterInput): void {
  const a = buildStarter(input);
  // 19.9 deterministic
  expect(buildStarter(input)).toEqual(a);

  // shape: four Scenes, every Section points at a non-empty Scene, inside the Song's own limits
  expect(a.scenes).toHaveLength(4);
  expect(a.song.length).toBeGreaterThan(0);
  expect(a.song.length).toBeLessThanOrEqual(MAX_SECTIONS);
  expect(totalBars(a.song)).toBeLessThanOrEqual(MAX_TOTAL_BARS);
  for (const s of a.song) {
    const scene = a.scenes[s.sceneIndex];
    expect(scene).toBeDefined();
    expect(isEmptyScene(scene as NonNullable<typeof scene>)).toBe(false);
  }
  expect((totalBars(a.song) * 240) / a.tempo).toBeLessThan(BOUNCE_LIMIT_SECONDS);

  // better-songs R4: no synth part, no patch, no Chords
  expect(a.patches).toEqual([]);
  for (const scene of a.scenes) {
    expect(scene.parts).toEqual([]);
    expect(validateScene(scene)).not.toBeNull();
  }
  for (const s of a.song) expect("chords" in s).toBe(false);

  // 19.8 lanes: a Lane is used only where the record has it, a greyed Lane is never unmuted
  const listed = new Map<string, boolean>();
  for (const s of input.stems) listed.set(s.kind, (listed.get(s.kind) ?? false) || s.greyed);
  const isLive = (k: string): boolean => (k === "original" ? listed.get(k) !== true : listed.has(k) && listed.get(k) === false);
  for (const scene of a.scenes) {
    for (const [kind, state] of Object.entries(scene.lanes)) {
      expect(kind === "original" || listed.has(kind)).toBe(true);
      if (!isLive(kind)) expect(state.mute).toBe(true);
    }
    // every Scene's phrase is a Passage on a live Lane, with a start before its end
    if (scene.phrase !== null) {
      expect(isLive(scene.phrase.kind)).toBe(true);
      expect(scene.phrase.end).toBeGreaterThan(scene.phrase.start);
    }
  }

  // Break: no synth, an empty drum pattern
  const brk = a.scenes[3] as NonNullable<(typeof a.scenes)[number]>;
  expect(brk.parts).toHaveLength(0);
  expect(brk.pattern.every((row) => row.every((on) => !on))).toBe(true);
}

describe("P45: Starter arrangement is deterministic, within limits, with no synth or chords", () => {
  it("P45 holds for any record input", () => {
    fc.assert(
      fc.property(fc.oneof(starterInput(), starterInputFull()), (input) => {
        check(input);
      }),
      { numRuns: 100 },
    );
  });

  it("P45 holds on the Passage path, where the Song has six Sections", () => {
    fc.assert(
      fc.property(starterInputWithBeatMap(), (input) => {
        check(input);
        const a = buildStarter(input);
        expect(a.fallback).toBe(false);
        expect(a.song).toHaveLength(6);
        for (const scene of a.scenes) expect(scene.phrase).not.toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  // Regression: the original greyed and every stem greyed (or none listed) left the Break empty.
  it("P45 regression: original greyed with no live stem keeps every Scene non-empty", () => {
    check({ recordKey: null, tempo: 60, phrase: null, stems: [{ kind: "original", greyed: true }] });
    check({
      recordKey: null,
      tempo: 180,
      phrase: { start: 1, end: 2 },
      stems: [
        { kind: "original", greyed: true },
        { kind: "voice", greyed: true },
      ],
    });
  });
});
