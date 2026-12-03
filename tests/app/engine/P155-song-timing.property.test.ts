// song-timing part 2, Property 2: driven by a fake clock over random songs, every Section starts on the Bar grid at
// the sum of the earlier Sections' bars x 240 / tempo, boundaries fall only on Bar lines, loops restart only on Bar
// lines, and the song stops at the end of its last Bar. The Song_Page and the séance build their player through
// songPlayerOptionsOf ("page"); the engine handed straight to the player ("engine") must give the same times.
// Validates: Requirements 2.3, 2.4, 2.5, 2.6, 2.7, 2.8
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Song } from "../../../src/app/audio/songTimeline";
import { expectedStarts, onGrid, runSong, sceneSpec } from "./songTimingRig";
import type { SceneSpec, TimingRun } from "./songTimingRig";

const EPS = 1e-6;

function checkRun(run: TimingRun, song: Song): void {
  const { t0, bar } = run;
  const total = song.reduce((n, s) => n + s.bars, 0);
  // Every boundary is a Bar line, one per line, from Bar 1 to the last Bar line.
  expect(run.boundaries.length).toBe(total);
  run.boundaries.forEach((b, i) => expect(Math.abs(b - (t0 + (i + 1) * bar))).toBeLessThan(EPS));
  // Every Section starts where the earlier Sections' bars say.
  const want = expectedStarts(song, t0, bar);
  expect(run.sectionStarts.length).toBe(want.length);
  run.sectionStarts.forEach((s, i) => expect(Math.abs(s - want[i]!)).toBeLessThan(EPS));
  // Loops restart only on Bar lines, and never at or after the end.
  for (const r of run.restarts) {
    expect(onGrid(r, t0, bar)).toBe(true);
    expect(r).toBeLessThan(t0 + total * bar - EPS);
  }
  // The song stops at the end of its last Bar, not before.
  expect(run.endedAt).not.toBeNull();
  expect(Math.abs(run.endedAt! - (t0 + total * bar))).toBeLessThan(EPS);
  expect(run.stillPlaying).toBe(false);
}

describe("song timing on the Bar grid (song-timing 2)", () => {
  it("DHB Take 1 at 118: sections 4, 8, 4, 4, 8, 4 over four Scenes", async () => {
    const specs = [sceneSpec(1.3, 2), sceneSpec(9.7, 4, true), sceneSpec(30.1, 2), sceneSpec(51.9, 4, true)];
    const song: Song = [0, 1, 2, 3, 1, 2].map((sceneIndex, i) => ({ sceneIndex, bars: [4, 8, 4, 4, 8, 4][i]! }));
    const run = await runSong(118, specs, song);
    checkRun(run, song);
    expect(run.sectionStarts[2]! - run.sectionStarts[1]!).toBeCloseTo(8 * (240 / 118), 6); // 16.27 s
  });

  it("DHB Take 2 at 118: six 4-bar Sections", async () => {
    const specs = [sceneSpec(1.3, 2), sceneSpec(9.7, 4, true), sceneSpec(30.1, 1), sceneSpec(51.9, 4)];
    const song: Song = [0, 1, 2, 3, 0, 1].map((sceneIndex) => ({ sceneIndex, bars: 4 }));
    checkRun(await runSong(118, specs, song), song);
  });

  it("a phrase that starts late does not move the first restart off the Bar grid", async () => {
    const song: Song = [{ sceneIndex: 0, bars: 4 }];
    checkRun(await runSong(120, [sceneSpec(3.1, 1)], song), song);
  });

  it("the song stops on its last Bar line, not up to the look-ahead before it", async () => {
    const song: Song = [{ sceneIndex: 0, bars: 2 }];
    checkRun(await runSong(90, [sceneSpec(0, 2)], song), song);
  });

  it("holds for random songs, Scenes and tempos, and the page wiring matches the engine wiring", async () => {
    const sceneArb: fc.Arbitrary<SceneSpec> = fc.record({
      start: fc.double({ min: 0, max: 60, noNaN: true }),
      bars: fc.integer({ min: 1, max: 8 }),
      locked: fc.boolean(),
    });
    const arb = fc
      .record({
        tempo: fc.integer({ min: 60, max: 180 }),
        scenes: fc.array(sceneArb, { minLength: 1, maxLength: 4 }),
        sections: fc.array(fc.record({ pick: fc.nat(), bars: fc.integer({ min: 1, max: 8 }) }), { minLength: 1, maxLength: 6 }),
      })
      .map(({ tempo, scenes, sections }) => ({
        tempo,
        scenes,
        song: sections.map((s) => ({ sceneIndex: s.pick % scenes.length, bars: s.bars })) as Song,
      }));
    await fc.assert(
      fc.asyncProperty(arb, async ({ tempo, scenes, song }) => {
        const page = await runSong(tempo, scenes, song, "page");
        checkRun(page, song);
        const engine = await runSong(tempo, scenes, song, "engine");
        expect(engine.sectionStarts.map((s) => s - engine.t0)).toEqual(page.sectionStarts.map((s) => s - page.t0));
        expect(engine.endedAt! - engine.t0).toBeCloseTo(page.endedAt! - page.t0, 9);
      }),
      { numRuns: 25 },
    );
  }, 120_000);
});
