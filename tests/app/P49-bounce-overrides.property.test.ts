// P49: Bounce schedule honours Section overrides.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { scheduleSong } from "../../src/app/audio/bounceSchedule.js";
import type { ScheduledEvent } from "../../src/app/audio/bounceSchedule.js";
import { STEPS, stepSeconds, voicesAt } from "../../src/app/audio/grid.js";
import { isEmptyScene } from "../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../src/app/audio/sceneModel.js";
import { sectionBarPlan } from "../../src/app/audio/songTimeline.js";
import type { Song } from "../../src/app/audio/songTimeline.js";
import { overrides, scene, sessionTempo } from "./generators.js";

const RUNS = { numRuns: 100 };
const EPS = 1e-9;

const slots = (): fc.Arbitrary<SceneSlot[]> =>
  fc.array(fc.option(scene(), { nil: null }), { minLength: 8, maxLength: 8 });

// Up to 8 Sections of 1 to 8 Bars; every Section holds overrides.
const overriddenSong = (): fc.Arbitrary<Song> =>
  fc.array(
    fc.record({
      sceneIndex: fc.integer({ min: 0, max: 7 }),
      bars: fc.integer({ min: 1, max: 8 }),
      overrides: overrides(),
    }),
    { minLength: 1, maxLength: 8 },
  );

const stripOverrides = (song: Song): Song =>
  song.map(({ sceneIndex, bars }) => ({ sceneIndex, bars }));

const explicitUndefined = (song: Song): Song =>
  song.map(({ sceneIndex, bars }) => ({ sceneIndex, bars, overrides: undefined }));

/** Step on the song clock of an event time; fails if the time is not on the grid. */
function stepOf(at: number, secs: number): number {
  const step = Math.round(at / secs);
  expect(Math.abs(at - step * secs)).toBeLessThan(EPS);
  return step;
}

const drumKeys = (events: readonly ScheduledEvent[], secs: number): string[] =>
  events
    .flatMap((e) => (e.kind === "drum" ? [`${stepOf(e.atSeconds, secs)}:${e.voice}`] : []))
    .sort();

/** Drum hits expected from the plan of each Bar (or the Scene's own pattern when `useOverrides` is false). */
function expectedDrums(song: Song, scenes: readonly SceneSlot[], useOverrides: boolean): string[] {
  const out: string[] = [];
  let cursor = 0;
  for (const section of song) {
    const sc = scenes[section.sceneIndex] ?? null;
    if (sc !== null && !isEmptyScene(sc)) {
      for (let bar = 0; bar < section.bars; bar++) {
        const drums = useOverrides ? sectionBarPlan(section, sc, bar).drums : sc.pattern;
        if (drums === null) continue;
        for (let s = 0; s < STEPS; s++) {
          for (const v of voicesAt(drums, s)) out.push(`${cursor + bar * STEPS + s}:${v}`);
        }
      }
    }
    cursor += section.bars * STEPS;
  }
  return out.sort();
}

describe("P49 bounce schedule honours Section overrides", () => {
  it("P49: drum events of every Bar equal the drums of sectionBarPlan", () => {
    // **Validates: Requirements 21.10, 21.14**
    fc.assert(
      fc.property(overriddenSong(), slots(), sessionTempo, (song, scenes, tempo) => {
        const secs = stepSeconds(tempo);
        const { events } = scheduleSong(song, scenes, tempo);
        expect(drumKeys(events, secs)).toEqual(expectedDrums(song, scenes, true));
      }),
      RUNS,
    );
  });

  it("P49: no event comes from a muted part and no drum plays in a drums-off Section", () => {
    // **Validates: Requirements 21.10, 21.14**
    fc.assert(
      fc.property(overriddenSong(), slots(), sessionTempo, (song, scenes, tempo) => {
        const secs = stepSeconds(tempo);
        const { events } = scheduleSong(song, scenes, tempo);
        const stripped = scheduleSong(stripOverrides(song), scenes, tempo).events;
        let start = 0;
        const keptSynth: string[] = [];
        const expectedSynth: string[] = [];
        for (const section of song) {
          const end = start + section.bars * STEPS;
          const sc = scenes[section.sceneIndex] ?? null;
          const muted = new Set(
            sc === null ? [] : [...(section.overrides?.mutedParts ?? [])].filter((p) => p < sc.parts.length),
          );
          const inSection = (e: ScheduledEvent) => {
            const step = stepOf(e.atSeconds, secs);
            return step >= start && step < end;
          };
          for (const e of events.filter(inSection)) {
            if (e.kind === "synth") {
              expect(muted.has(e.partIndex)).toBe(false);
              keptSynth.push(JSON.stringify(e));
            }
            if (e.kind === "drum" && section.overrides?.drumsOff === true) {
              throw new Error(`drum event in drums-off Section at ${e.atSeconds}`);
            }
          }
          for (const e of stripped.filter(inSection)) {
            if (e.kind === "synth" && !muted.has(e.partIndex)) expectedSynth.push(JSON.stringify(e));
          }
          start = end;
        }
        // Muting removes events and changes nothing else about the synth events.
        expect(keptSynth.sort()).toEqual(expectedSynth.sort());
      }),
      RUNS,
    );
  }, 60_000);

  it("P49: with the overrides fields removed the schedule follows the pre-override rules", () => {
    // **Validates: Requirements 21.16**
    fc.assert(
      fc.property(overriddenSong(), slots(), sessionTempo, (song, scenes, tempo) => {
        const secs = stepSeconds(tempo);
        const stripped = stripOverrides(song);
        const a = scheduleSong(stripped, scenes, tempo);
        const b = scheduleSong(explicitUndefined(stripped), scenes, tempo);
        expect(b).toEqual(a);
        // Reference: drums come straight from each Scene's own pattern, every Bar.
        expect(drumKeys(a.events, secs)).toEqual(expectedDrums(stripped, scenes, false));
        expect(a.totalSeconds).toBeCloseTo(stripped.reduce((n, s) => n + s.bars, 0) * STEPS * secs, 9);
      }),
      RUNS,
    );
  });

  it("P49: regression, a fill Section ends on the fill and a drums-off Section is silent", () => {
    // **Validates: Requirements 21.10, 21.14**
    fc.assert(
      fc.property(scene(), overrides(), sessionTempo, (sc, o, tempo) => {
        const song: Song = [{ sceneIndex: 0, bars: 2, overrides: o }];
        const secs = stepSeconds(tempo);
        const { events } = scheduleSong(song, [sc], tempo);
        const drums = drumKeys(events, secs);
        if (o.drumsOff === true) expect(drums).toEqual([]);
        expect(drums).toEqual(expectedDrums(song, [sc], true));
      }),
      RUNS,
    );
  });
});
