// P68: A starter plays whole cycles (song-form-polish R1).
// **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FORMS } from "../../src/app/audio/forms.js";
import { MAX_SECTIONS, MAX_TOTAL_BARS, totalBars } from "../../src/app/audio/songTimeline.js";
import type { Song } from "../../src/app/audio/songTimeline.js";
import { STARTER_SECTIONS, buildStarter } from "../../src/app/audio/starter.js";
import { starterFormOf, starterSections } from "../../src/app/audio/starterChords.js";
import type { StarterForm } from "../../src/app/audio/starterChords.js";
import { starterInput } from "./generators.js";

const STYLES: Record<StarterForm, string> = { blues: "blues", aaba: "dance-band", "verse-chorus": "hot-jazz" };
const form = fc.constantFrom<StarterForm>("blues", "aaba", "verse-chorus");

/** Each Verse (Scene 1) directly followed by a Chorus (Scene 2). */
function pairs(song: Song): { verse: Song[number]; chorus: Song[number] }[] {
  const out: { verse: Song[number]; chorus: Song[number] }[] = [];
  song.forEach((s, i) => {
    const next = song[i + 1];
    if (s.sceneIndex === 1 && next !== undefined && next.sceneIndex === 2) out.push({ verse: s, chorus: next });
  });
  return out;
}

describe("P68 starter whole cycles", () => {
  it("P68: every Verse plus Chorus pair begins at bar 1 of the run; blues pairs end on the V7 of bar 12; AABA pairs are whole phrases", () => {
    fc.assert(
      fc.property(starterInput(), form, (input, f) => {
        const a = buildStarter({ ...input, recordStyle: STYLES[f] });
        expect(starterFormOf(STYLES[f])).toBe(f);
        const ps = pairs(a.song);
        expect(ps).toHaveLength(2);
        const blues = FORMS["twelve-bar-blues"][0]?.chords ?? [];
        const A = FORMS["aaba-32"][0]?.chords ?? [];
        for (const { verse, chorus } of ps) {
          const chords = [...(verse.chords ?? []), ...(chorus.chords ?? [])];
          expect(chords).toHaveLength(verse.bars + chorus.bars);
          if (f === "blues") {
            expect(verse.bars).toBe(4);
            expect(chorus.bars).toBe(8);
            expect(chords).toEqual(blues);
            expect(chords[11]).toBe("V7");
          } else if (f === "aaba") {
            expect((verse.bars + chorus.bars) % A.length).toBe(0);
            expect(chords).toEqual(chords.map((_, i) => A[i % A.length]));
            expect(chords.slice(0, A.length)).toEqual(A);
          } else {
            expect([verse.bars, chorus.bars]).toEqual([4, 4]);
          }
        }
        // Intro and Break stay on the tonic, and the Song stays inside its limits.
        for (const s of a.song) if (s.sceneIndex === 0 || s.sceneIndex === 3) expect(s.chords).toEqual(Array(s.bars).fill("1"));
        expect(a.song.length).toBeLessThanOrEqual(MAX_SECTIONS);
        expect(totalBars(a.song)).toBeLessThanOrEqual(MAX_TOTAL_BARS);
        expect((totalBars(a.song) * 240) / input.tempo).toBeLessThan(600);
        // The Song ends on a whole cycle: its last Section is the Chorus that closes a Pair.
        expect(a.song[a.song.length - 1]?.sceneIndex).toBe(2);
      }),
      { numRuns: 150 },
    );
  });

  it("P68: verse-chorus and AABA keep today's shape; blues widens only its Chorus", () => {
    expect(starterSections("verse-chorus")).toEqual(STARTER_SECTIONS);
    expect(starterSections("aaba")).toEqual(STARTER_SECTIONS);
    expect(starterSections("blues").map(([s, b]) => [s, b])).toEqual([[0, 2], [1, 4], [2, 8], [3, 2], [1, 4], [2, 8]]);
  });
});
