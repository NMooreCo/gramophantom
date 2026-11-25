// P59: Transitions stay one per boundary and inside their Sections (the-program R19, R20).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { scheduleSong } from "../../src/app/audio/bounceSchedule.js";
import type { BounceSchedule } from "../../src/app/audio/bounceSchedule.js";
import { STEPS, stepSeconds } from "../../src/app/audio/grid.js";
import { parseProjectText, serializeProject } from "../../src/app/audio/projectSchema.js";
import { TRANSITION_CHOICES, scheduleTransitions, setTransition, transitionOf } from "../../src/app/audio/transitions.js";
import type { Song } from "../../src/app/audio/songTimeline.js";
import { projectFile, sessionTempo } from "./generators.js";

const withTransitions = projectFile()
  .filter((p) => p.song.length > 0)
  .chain((p) =>
    fc.array(fc.tuple(fc.nat(p.song.length - 1), fc.constantFrom(...TRANSITION_CHOICES), fc.nat()), { maxLength: 10 }).map((sets) => {
      let song: Song = p.song;
      for (const [i, c, seed] of sets) song = setTransition(song, i, c, seed);
      return { ...p, song: [...song] };
    }),
  );

describe("P59 transitions", () => {
  it("P59: one transition per boundary, each effect inside its Section (a Drop inside the next one's first Bar), none negative, and the Project round-trips", () => {
    // **Validates: Requirements 19.1, 19.7, 19.9, 20.8**
    fc.assert(
      fc.property(withTransitions, sessionTempo, fc.boolean(), (p, tempo, voice) => {
        for (const s of p.song) {
          const o = s.overrides;
          expect(o?.fill !== undefined && o?.transition !== undefined).toBe(false);
        }
        const bar = STEPS * stepSeconds(tempo);
        const starts: number[] = [];
        let c = 0;
        for (const s of p.song) {
          starts.push(c);
          c += s.bars * bar;
        }
        const effects = scheduleTransitions(p.song, tempo, { voiceLane: voice ? "voice" : null });
        for (const e of effects) {
          const s = p.song[e.sectionIndex]!;
          const from = starts[e.sectionIndex]!;
          const to = from + s.bars * bar;
          expect(e.endSeconds).toBeGreaterThanOrEqual(e.startSeconds);
          expect(e.startSeconds).toBeGreaterThanOrEqual(from - 1e-9);
          if (e.kind === "drop") {
            expect(voice).toBe(true);
            expect(transitionOf(p.song[e.sectionIndex - 1])).toBe("drop");
            expect(e.endSeconds).toBeLessThanOrEqual(Math.min(to, from + bar) + 1e-9);
          } else {
            expect(e.endSeconds).toBeLessThanOrEqual(to + 1e-9);
            expect(transitionOf(s)).toBe(e.kind);
          }
        }
        const perSection = new Map<number, number>();
        for (const e of effects) if (e.kind !== "drop") perSection.set(e.sectionIndex, (perSection.get(e.sectionIndex) ?? 0) + 1);
        for (const n of perSection.values()) expect(n).toBe(1);
        const back = parseProjectText(serializeProject(p));
        expect(back.ok).toBe(true);
        if (back.ok) expect(back.project.song).toEqual(p.song);
      }),
      { numRuns: 100 },
    );
  }, 60_000);

  it("P59: with no transitions the schedule equals the song-builder schedule (the v1 starter fixture)", () => {
    // **Validates: Requirements 20.8**
    const text = readFileSync(resolve(__dirname, "fixtures/v1-starter-file.json"), "utf8");
    const want = JSON.parse(readFileSync(resolve(__dirname, "fixtures/v1-starter-schedule.json"), "utf8")) as BounceSchedule;
    const r = parseProjectText(text, "fixture-record");
    if (!r.ok) throw new Error(r.message);
    const p = r.project;
    expect(scheduleTransitions(p.song, p.tempo, { voiceLane: "voice" })).toEqual([]);
    const got = scheduleSong(p.song, p.scenes, p.tempo, { voiceLane: "voice" });
    expect(got.events.filter((e) => e.kind !== "pad")).toEqual(want.events.filter((e) => e.kind !== "pad"));
  });
});
