// P65: The starter has no chord plan, no bass and no melody
// (spec: first-visit R2, superseded by better-songs Requirement 4; task 11.1).
// **Validates: Requirements 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.11, 2.15**
// **Validates (better-songs): Requirements 4.1, 4.2, 4.3, 10.3**
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildStarter } from "../../src/app/audio/starter.js";
import { starterFormOf } from "../../src/app/audio/starterChords.js";
import { starterInput, starterInputFull, starterInputWithBeatMap } from "./generators.js";

const styles = fc.oneof(
  fc.constantFrom("blues", "hot-jazz", "dance-band", "old-time", "stage-and-parlor"),
  fc.string({ maxLength: 12 }),
  fc.constant(undefined),
);

describe("P65 starter has no chords, bass or melody", () => {
  it("P65: no Section carries a chords field, no Scene has a synth part, and the style changes none of that", () => {
    fc.assert(
      fc.property(fc.oneof(starterInput(), starterInputFull(), starterInputWithBeatMap()), styles, (input, style) => {
        const a = buildStarter({ ...input, recordStyle: style });
        expect(buildStarter({ ...input, recordStyle: style })).toEqual(a);
        for (const s of a.song) expect("chords" in s).toBe(false);
        for (const scene of a.scenes) expect(scene.parts).toEqual([]);
        expect(a.patches).toEqual([]);
      }),
      { numRuns: 150 },
    );
  });

  it("P65: starter.ts does not import starterChords or call bassPart or melodyPart", () => {
    const src = readFileSync(new URL("../../src/app/audio/starter.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/starterChords/);
    expect(src).not.toMatch(/\bbassPart\s*\(/);
    expect(src).not.toMatch(/\bmelodyPart\s*\(/);
  });

  it("P65: the style helper still maps every crate key as before", () => {
    expect(starterFormOf("blues")).toBe("blues");
    expect(starterFormOf("dance-band")).toBe("aaba");
    expect(starterFormOf("stage-and-parlor")).toBe("aaba");
    for (const k of ["hot-jazz", "old-time", "", undefined, null, "anything"]) expect(starterFormOf(k)).toBe("verse-chorus");
  });
});
