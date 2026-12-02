// Feature: better-songs, Property 141: No synth part, patch or chords ever appear
// **Validates: Requirements 4.1, 4.2, 4.3, 6.1**
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildStarter } from "../../src/app/audio/starter";
import { starterInputFull, starterInputWithBeatMap } from "./generators";

const inputs = fc.oneof(starterInputFull(), starterInputWithBeatMap());

describe("P141 buildStarter writes no synth part, patch or chords", () => {
  it("has empty parts, no patches and no Section chords", () => {
    fc.assert(
      fc.property(inputs, (input) => {
        const st = buildStarter(input);
        expect(st.patches).toEqual([]);
        for (const scene of st.scenes) expect(scene.parts).toEqual([]);
        for (const section of st.song) expect(section.chords).toBeUndefined();
        expect(st.song.every((s) => !("chords" in s))).toBe(true);
      }),
      { numRuns: 150 },
    );
  });

  it("reaches the planner path for generated beat maps", () => {
    fc.assert(
      fc.property(starterInputWithBeatMap(), (input) => {
        const st = buildStarter(input);
        expect(st.scenes).toHaveLength(4);
        expect(st.patches).toEqual([]);
        for (const scene of st.scenes) expect(scene.parts).toEqual([]);
        for (const section of st.song) expect("chords" in section).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it("starter.ts never imports starterChords or calls bassPart or melodyPart", () => {
    const src = readFileSync(new URL("../../src/app/audio/starter.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/starterChords/);
    expect(src).not.toMatch(/\bbassPart\s*\(/);
    expect(src).not.toMatch(/\bmelodyPart\s*\(/);
  });
});
