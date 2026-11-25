// Property P45: Starter arrangement is deterministic, in key, within limits (spec: song-builder, task 21.3).
// **Validates: Requirements 19.4, 19.7, 19.8, 19.9, 19.10, 19.11**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FACTORY_PRESETS } from "../../src/app/audio/factoryPresets.js";
import { validatePatch } from "../../src/app/audio/patchSchema.js";
import { validateSynthPart } from "../../src/app/audio/rollNotes.js";
import { scaleRows } from "../../src/app/audio/scale.js";
import { isEmptyScene, validateScene } from "../../src/app/audio/sceneModel.js";
import { BASS_RANGE, MELODY_RANGE, STARTER_SECTIONS, buildStarter } from "../../src/app/audio/starter.js";
import type { StarterInput } from "../../src/app/audio/starter.js";
import { MAX_SECTIONS, MAX_TOTAL_BARS, totalBars } from "../../src/app/audio/songTimeline.js";
import { starterInput } from "./generators.js";

const C_MAJOR = { tonic: 0 as const, mode: "major" as const, cents: 0 };
const BOUNCE_LIMIT_SECONDS = 600;
const engineOf = (id: string): string | undefined => FACTORY_PRESETS.find((f) => f.id === id)?.patch.engine;

function check(input: StarterInput): void {
  const a = buildStarter(input);
  // 19.9 deterministic
  expect(buildStarter(input)).toEqual(a);

  // 19.4 and 19.10 shape
  expect(a.scenes).toHaveLength(4);
  expect(a.song.map((s) => [s.sceneIndex, s.bars])).toEqual(STARTER_SECTIONS.map(([i, b]) => [i, b]));
  expect(a.song).toHaveLength(6);
  expect(totalBars(a.song)).toBe(20);
  expect(a.song.length).toBeLessThanOrEqual(MAX_SECTIONS);
  expect(totalBars(a.song)).toBeLessThanOrEqual(MAX_TOTAL_BARS);
  for (const s of a.song) {
    const scene = a.scenes[s.sceneIndex];
    expect(scene).toBeDefined();
    expect(isEmptyScene(scene as NonNullable<typeof scene>)).toBe(false);
  }
  expect((totalBars(a.song) * 240) / input.tempo).toBeLessThan(BOUNCE_LIMIT_SECONDS);

  // 19.7 in key, or chromatic C major
  expect(a.noKey).toBe(input.recordKey === null);
  const onScale = new Set(scaleRows(input.recordKey ?? C_MAJOR));
  const expectedSnap = input.recordKey === null ? "chromatic" : "scale";
  for (const scene of a.scenes) {
    for (const part of scene.parts) {
      expect(part.snapMode).toBe(expectedSnap);
      const range = engineOf(part.patchId) === "upright-bass" || engineOf(part.patchId) === "sampler" ? BASS_RANGE : MELODY_RANGE;
      for (const n of part.notes) {
        expect(onScale.has(n.pitch)).toBe(true);
        expect(n.pitch).toBeGreaterThanOrEqual(range.min);
        expect(n.pitch).toBeLessThanOrEqual(range.max);
      }
    }
  }

  // 19.8 lanes
  const listed = new Map<string, boolean>();
  for (const s of input.stems) listed.set(s.kind, (listed.get(s.kind) ?? false) || s.greyed);
  const isLive = (k: string): boolean => (k === "original" ? listed.get(k) !== true : listed.has(k) && listed.get(k) === false);
  for (const scene of a.scenes) {
    for (const [kind, state] of Object.entries(scene.lanes)) {
      // a Lane is used only where the record has it (the reference lane counts unless greyed)
      expect(kind === "original" || listed.has(kind)).toBe(true);
      // a greyed Lane is never unmuted
      if (!isLive(kind)) expect(state.mute).toBe(true);
    }
    if (scene.phrase !== null) expect(isLive(scene.phrase.kind)).toBe(true);
  }
  const lead = ["voice", "band", "original"].find(isLive) ?? null;
  for (const scene of a.scenes) {
    if (scene.phrase !== null) {
      expect(scene.phrase.kind).toBe(lead);
      expect(scene.phrase.start).toBe((input.phrase as NonNullable<typeof input.phrase>).start);
    }
  }
  if (input.phrase === null || lead === null) {
    for (const scene of a.scenes) {
      expect(scene.phrase).toBeNull();
      expect(scene.padSteps.every((c) => c === null)).toBe(true);
      expect(scene.parts.some((p) => engineOf(p.patchId) === "sampler")).toBe(false);
    }
    expect(a.patches.some((p) => p.engine === "sampler")).toBe(false);
  }
  // Break: every stem Lane muted, the reference unmuted when live, nothing else
  const brk = a.scenes[3] as NonNullable<(typeof a.scenes)[number]>;
  for (const [kind, state] of Object.entries(brk.lanes)) {
    if (kind === "original" && isLive(kind)) expect(state.mute).toBe(false);
    else expect(state.mute).toBe(true);
  }
  expect(brk.parts).toHaveLength(0);
  expect(brk.padSteps.every((c) => c === null)).toBe(true);
  expect(brk.pattern.every((row) => row.every((on) => !on))).toBe(true);

  // 19.11 validators
  for (const scene of a.scenes) {
    expect(validateScene(scene)).not.toBeNull();
    expect(scene.parts.length).toBeLessThanOrEqual(4);
    for (const part of scene.parts) {
      expect(validateSynthPart(part)).not.toBeNull();
      expect(FACTORY_PRESETS.some((f) => f.id === part.patchId)).toBe(true);
    }
  }
  for (const p of a.patches) expect(validatePatch(p).ok).toBe(true);
}

describe("P45: Starter arrangement is deterministic, in key, within limits", () => {
  it("P45 holds for any record input", () => {
    fc.assert(
      fc.property(starterInput(), (input) => {
        check(input);
      }),
      { numRuns: 100 },
    );
  });

  // Regression: the original greyed and every stem greyed (or none listed) left the Break empty.
  it("P45 regression: original greyed with no live stem keeps the Break non-empty", () => {
    check({ recordKey: null, tempo: 60, phrase: null, stems: [{ kind: "original", greyed: true }] });
    check({
      recordKey: C_MAJOR,
      tempo: 180,
      phrase: { start: 1, end: 2 },
      stems: [
        { kind: "original", greyed: true },
        { kind: "voice", greyed: true },
      ],
    });
  });
});
