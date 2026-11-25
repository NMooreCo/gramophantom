// P65: The starter's chord plan (first-visit R2).
// **Validates: Requirements 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.11, 2.15**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isChord } from "../../src/app/audio/chords.js";
import { FORMS } from "../../src/app/audio/forms.js";
import { buildStarter } from "../../src/app/audio/starter.js";
import { starterFormOf } from "../../src/app/audio/starterChords.js";
import { starterInput } from "./generators.js";

const styles = fc.oneof(
  fc.constantFrom("blues", "hot-jazz", "dance-band", "old-time", "stage-and-parlor"),
  fc.string({ maxLength: 12 }),
  fc.constant(undefined),
);

describe("P65 starter chords", () => {
  it("P65: every Chord is valid, each list matches its Bars, the plan is deterministic and the progression is the form's", () => {
    fc.assert(
      fc.property(starterInput(), styles, (input, style) => {
        const a = buildStarter({ ...input, recordStyle: style });
        expect(buildStarter({ ...input, recordStyle: style })).toEqual(a);
        for (const s of a.song) {
          expect(s.chords).toBeDefined();
          expect(s.chords).toHaveLength(s.bars);
          for (const c of s.chords ?? []) expect(isChord(c)).toBe(true);
        }
        // Only the Chords and the blues Chorus length depend on the style: Scenes, Patches and banks do not.
        const plain = buildStarter({ ...input });
        expect(a.scenes).toEqual(plain.scenes);
        expect(a.patches).toEqual(plain.patches);
        expect(a.banks).toEqual(plain.banks);
        const shape = (song: typeof a.song) => song.map((s) => [s.sceneIndex, s.bars]);
        if (starterFormOf(style) !== "blues") expect(shape(a.song)).toEqual(shape(plain.song));
        else expect(shape(a.song).map(([i]) => i)).toEqual(shape(plain.song).map(([i]) => i));
        // Intro and Break (Scenes 0 and 3) stay on the tonic in every form.
        for (const s of a.song) if (s.sceneIndex === 0 || s.sceneIndex === 3) expect(s.chords).toEqual(Array(s.bars).fill("1"));
        const run = a.song.filter((s) => s.sceneIndex === 1 || s.sceneIndex === 2).flatMap((s) => [...(s.chords ?? [])]);
        const form = starterFormOf(style);
        if (form === "blues") {
          const blues = FORMS["twelve-bar-blues"][0]?.chords ?? [];
          expect(run.slice(0, 12)).toEqual(blues);
          expect(run.slice(12)).toEqual(blues.slice(0, run.length - 12));
        } else if (form === "aaba") {
          const A = FORMS["aaba-32"][0]?.chords ?? [];
          expect(run).toEqual(run.map((_, i) => A[i % A.length]));
        } else {
          for (const s of a.song) {
            const list = FORMS["verse-chorus"][s.sceneIndex === 1 ? 0 : 1]?.chords ?? [];
            if (s.sceneIndex === 1 || s.sceneIndex === 2) expect(s.chords).toEqual(list.slice(0, s.bars));
          }
        }
      }),
      { numRuns: 150 },
    );
  });

  it("P65: the style only picks the form; every crate key maps as the requirements say", () => {
    expect(starterFormOf("blues")).toBe("blues");
    expect(starterFormOf("dance-band")).toBe("aaba");
    expect(starterFormOf("stage-and-parlor")).toBe("aaba");
    for (const k of ["hot-jazz", "old-time", "", undefined, null, "anything"]) expect(starterFormOf(k)).toBe("verse-chorus");
  });
});
