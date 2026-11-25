// P56: Track mutes round-trip and the bounce schedule agrees with the Track plan (the-program R14).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { scheduleSong } from "../../src/app/audio/bounceSchedule.js";
import { STEPS, stepSeconds } from "../../src/app/audio/grid.js";
import { parseProjectText, serializeProject } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { moveSection, resizeSection } from "../../src/app/audio/songTimeline.js";
import type { Section, Song } from "../../src/app/audio/songTimeline.js";
import { barPlan, isTrackMuted, sectionMutesOf, setTrackMute } from "../../src/app/audio/trackPlan.js";
import type { TrackId } from "../../src/app/audio/trackPlan.js";
import { projectFile } from "./generators.js";

const trackId = (banks: readonly string[]): fc.Arbitrary<TrackId> =>
  fc.oneof(
    fc.constantFrom<TrackId>("original", "drums", "lane:voice", "lane:band", "lane:instrument-piano", "part:0", "part:1", "part:3"),
    fc.constantFrom(...banks).map((b) => `bank:${b}` as TrackId),
  );

/** A Project whose Song has Sections with Track_Mutes set through setTrackMute. */
const muted = (): fc.Arbitrary<{ p: ProjectFile; sets: [number, TrackId, boolean][] }> =>
  projectFile()
    .filter((p) => p.song.length > 0)
    .chain((p) =>
      fc
        .array(fc.tuple(fc.nat(p.song.length - 1), trackId(p.banks.map((b) => b.id)), fc.boolean()), { maxLength: 12 })
        .map((sets) => {
          let song: Song = p.song;
          for (const [i, t, on] of sets) song = setTrackMute(song, i, t, on);
          return { p: { ...p, song: [...song] }, sets };
        }),
    );

describe("P56 track mutes", () => {
  it("P56: no pad event comes from a muted bank, and every other event equals the schedule without the bank mutes", () => {
    // **Validates: Requirements 14.4, 14.5, 14.6, 14.8, 14.10**
    fc.assert(
      fc.property(muted(), ({ p }) => {
        const secs = stepSeconds(p.tempo);
        const s = scheduleSong(p.song, p.scenes, p.tempo, { banks: p.banks });
        const unmutedSong: Song = p.song.map((sec) => {
          const { trackMutes: _t, ...rest } = sec.overrides ?? {};
          const { overrides: _o, ...base } = sec;
          return Object.keys(rest).length === 0 ? base : { ...base, overrides: rest };
        });
        const plain = scheduleSong(unmutedSong, p.scenes, p.tempo, { banks: p.banks });
        let start = 0;
        const bounds = p.song.map((sec) => {
          const b = { from: start, to: start + sec.bars * STEPS, sec };
          start = b.to;
          return b;
        });
        const sectionOf = (at: number): Section => {
          const step = Math.round(at / secs);
          return (bounds.find((b) => step >= b.from && step < b.to) as { sec: Section }).sec;
        };
        const kept = plain.events.filter((e) => !(e.kind === "pad" && sectionMutesOf(sectionOf(e.atSeconds)).banks.has(e.bankId)));
        expect(s.events).toEqual(kept);
        for (const e of s.events) if (e.kind === "pad") expect(isTrackMuted(sectionOf(e.atSeconds), `bank:${e.bankId}`)).toBe(false);
        // The bar plan carries the same bank and lane mutes as the Section.
        p.song.forEach((sec) => {
          const scene = p.scenes[sec.sceneIndex];
          if (scene === null || scene === undefined) return;
          const plan = barPlan(sec, scene, 0);
          expect([...plan.mutedBanks].sort()).toEqual([...sectionMutesOf(sec).banks].sort());
        });
      }),
      { numRuns: 100 },
    );
  }, 60_000);

  it("P56: setTrackMute then reading gives the same state; Track_Mutes survive a move, a resize and a save", () => {
    // **Validates: Requirements 13.9, 14.1, 14.2, 14.3, 14.10**
    fc.assert(
      fc.property(muted(), fc.nat(), fc.nat(), fc.integer({ min: 1, max: 8 }), ({ p, sets }, a, b, bars) => {
        const last = new Map<string, boolean>();
        for (const [i, t, on] of sets) last.set(`${i}|${t}`, on);
        for (const [key, on] of last) {
          const [i, t] = key.split("|") as [string, TrackId];
          expect(isTrackMuted(p.song[Number(i)] as Section, t)).toBe(on);
        }
        // No empty overrides are left behind.
        for (const sec of p.song) if (sec.overrides !== undefined) expect(Object.keys(sec.overrides).length).toBeGreaterThan(0);
        const n = p.song.length;
        const moved = moveSection(p.song, a % n, b % n);
        const keys = (song: Song) => song.map((s) => JSON.stringify(s.overrides ?? null)).sort();
        expect(keys(moved)).toEqual(keys(p.song));
        const r = resizeSection(p.song, a % n, bars);
        if (r.ok) expect(r.song[a % n]?.overrides).toEqual(p.song[a % n]?.overrides);
        const back = parseProjectText(serializeProject(p));
        expect(back.ok).toBe(true);
        if (back.ok) expect(back.project.song).toEqual(p.song);
      }),
      { numRuns: 100 },
    );
  }, 60_000);
});
