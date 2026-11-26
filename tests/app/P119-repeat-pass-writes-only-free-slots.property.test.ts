// Feature: scene-variations, Property 119: For all Songs and Scene_Slots, a Repeat_Pass changes no Scene_Slot that held content, writes only into slots that were empty, leaves the Song's Section count and every Section's Bars unchanged, and gives a Project that passes validateProject.
// **Validates: Requirements 5.10**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { libraryOf } from "../../src/app/audio/patchLibrary.js";
import { validateProject } from "../../src/app/audio/projectSchema.js";
import { isEmptyScene, SCENE_SLOTS } from "../../src/app/audio/sceneModel.js";
import type { SceneSlot } from "../../src/app/audio/sceneModel.js";
import type { Song } from "../../src/app/audio/songTimeline.js";
import { ASPECTS, planRepeatPass, repeatedSections } from "../../src/app/audio/variation.js";
import type { RepeatPassBase } from "../../src/app/audio/variation.js";
import { useVariations } from "../../src/app/screens/SeanceTable/useVariations.js";
import { padBanks } from "./generators.js";
import { renderHook } from "./renderHook.js";
import { fcEnds, fcRecordKey, fcSongWithRepeats, projectAround } from "./variation-generators.js";
import { RUNS } from "./variation-helpers.js";

const wasEmpty = (s: SceneSlot | undefined): boolean => s === undefined || s === null || isEmptyScene(s);

describe("P119 a Repeat_Pass writes only free slots", () => {
  it("through planRepeatPass", () => {
    fc.assert(
      fc.property(fcSongWithRepeats(), padBanks(), fcRecordKey(), fc.string({ maxLength: 12 }), fcEnds(), ({ slots, song }, banks, key, recordId, ends) => {
        const before = JSON.stringify(slots);
        const songBefore = JSON.stringify(song);
        const base: RepeatPassBase = { aspects: new Set(ASPECTS), key, banks, library: libraryOf([]) };
        const plan = planRepeatPass(slots, song, base, recordId);

        // inputs untouched
        expect(JSON.stringify(slots)).toBe(before);
        expect(JSON.stringify(song)).toBe(songBefore);

        // only empty slots are written; occupied slots are identical
        expect(plan.slots).toHaveLength(SCENE_SLOTS);
        for (let i = 0; i < SCENE_SLOTS; i++) {
          if (plan.written.includes(i)) expect(wasEmpty(slots[i])).toBe(true);
          else expect(JSON.stringify(plan.slots[i])).toBe(JSON.stringify(slots[i] ?? null));
          if (!wasEmpty(slots[i])) expect(plan.slots[i]).toEqual(slots[i]);
        }

        // each written slot used once
        expect(new Set(plan.written).size).toBe(plan.written.length);
        expect(plan.varied).toBe(plan.written.length);

        // Section count, bars, chords, overrides kept
        expect(plan.song).toHaveLength(song.length);
        plan.song.forEach((s, i) => {
          const o = song[i] as Song[number];
          expect(s.bars).toBe(o.bars);
          expect(s.chords).toEqual(o.chords);
          expect(s.overrides).toEqual(o.overrides);
        });

        // first Section of each Scene keeps its sceneIndex
        const repeated = new Set(repeatedSections(song));
        song.forEach((o, i) => {
          if (!repeated.has(i)) expect(plan.song[i]?.sceneIndex).toBe(o.sceneIndex);
        });
        // a Section that changed is a Repeated_Section pointing at a written slot
        plan.song.forEach((s, i) => {
          if (s.sceneIndex !== (song[i] as Song[number]).sceneIndex) {
            expect(repeated.has(i)).toBe(true);
            expect(plan.written).toContain(s.sceneIndex);
          }
        });

        // valid Project
        const project = projectAround({ scenes: plan.slots, song: plan.song, banks, ends });
        const checked = validateProject(JSON.parse(JSON.stringify(project)));
        expect(checked.ok).toBe(true);
      }),
      { numRuns: RUNS },
    );
  }, 120_000);

  it("useVariations.onRepeatPass applies the plan", () => {
    fc.assert(
      fc.property(fcSongWithRepeats(), padBanks(), ({ slots, song }, banks) => {
        let curSlots: SceneSlot[] = [...slots];
        let curSong: Song = song;
        const said: string[] = [];
        const library = libraryOf([]);
        const hook = renderHook(() =>
          useVariations({
            scenes: { slots: curSlots, applyNow: () => undefined } as never,
            project: {
              song: curSong,
              loadId: 0,
              library,
              banks,
              currentProject: () => ({ patches: [] }),
              setScenes: (f: SceneSlot[] | ((p: SceneSlot[]) => SceneSlot[])) => {
                curSlots = typeof f === "function" ? f(curSlots) : f;
              },
              setSong: (s: Song) => {
                curSong = s;
              },
            } as never,
            recordId: "rec",
            recordKey: null,
            announce: (m) => said.push(m),
          }),
        );
        const plan = planRepeatPass(slots, song, { aspects: new Set(ASPECTS), key: null, banks, library }, "rec");
        if (hook.current.repeatDisabledReason !== "") {
          hook.act(() => hook.current.onRepeatPass());
          expect(curSlots).toEqual(slots);
          expect(curSong).toEqual(song);
          return;
        }
        hook.act(() => hook.current.onRepeatPass());
        if (plan.varied === 0) {
          expect(curSlots).toEqual(slots);
          expect(curSong).toEqual(song);
        } else {
          expect(curSlots).toEqual(plan.slots);
          expect(curSong).toEqual(plan.song);
          expect(said).toHaveLength(1);
        }
      }),
      { numRuns: RUNS },
    );
  }, 120_000);
});
