// song-shelf task 4.5: the Variant_Table and 8 distinct Takes on the golden inputs.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets";
import { buildStarter } from "../../../src/app/audio/starter";
import type { StarterInput, StarterLaneInput } from "../../../src/app/audio/starter";
import { TAKE_MAX_BARS, TAKE_MAX_SECTIONS, variantTable } from "../../../src/app/audio/starterTake";

const golden = JSON.parse(readFileSync(new URL("../fixtures/starter-take1-golden.json", import.meta.url), "utf8")) as {
  cases: { name: string; input: StarterInput }[];
};

describe("Variant_Table", () => {
  for (const family of ["blues", "other"] as const) {
    it(`${family}: entries are distinct and within limits`, () => {
      const table = variantTable(family);
      expect(table.length).toBeGreaterThanOrEqual(7);
      const keys = table.map((e) => `${e.form}:${JSON.stringify(e.sections)}`);
      expect(new Set(keys).size).toBe(table.length);
      for (const e of table) {
        expect(e.sections.reduce((n, s) => n + s[1], 0)).toBeLessThanOrEqual(TAKE_MAX_BARS);
        expect(e.sections.length).toBeLessThanOrEqual(TAKE_MAX_SECTIONS);
        expect(e.sections.every(([scene, bars]) => scene >= 0 && scene <= 3 && Number.isInteger(bars) && bars >= 1)).toBe(true);
      }
    });
  }
});

// better-songs 11.4: the golden inputs carry no beat maps, so every Take fell back and was identical.
// Give each lane a beat map and uneven beat energies, so the Passages and Light_Kit variants can differ by Take.
function withBeatMaps(input: StarterInput): StarterInput {
  const lanes: StarterLaneInput[] = input.stems.map((s, li) => {
    const count = 400;
    const interval = 0.5;
    const beats = Array.from({ length: count }, (_, i) => 0.25 + i * interval);
    const energies = Array.from({ length: count - 1 }, (_, i) => 0.05 + 0.9 * Math.abs(Math.sin((i + li * 7) / 9)));
    return { kind: s.kind, greyed: s.greyed, beats, energies, durationSeconds: 0.25 + count * interval + 0.5, slices: null };
  });
  return { ...input, recordId: input.recordId ?? "golden", lanes };
}

describe("Takes 1 to 8 on the golden inputs", () => {
  for (const c of golden.cases) {
    // Only a case with a non-greyed stem can leave the fallback.
    const usable = c.input.stems.some((s) => !s.greyed);
    it(`${c.name}: Takes differ`, () => {
      const seen = new Set<string>();
      for (let take = 1; take <= 8; take++) {
        const s = buildStarter({ ...withBeatMaps(c.input), take });
        seen.add(JSON.stringify({ scenes: s.scenes, song: s.song, patches: s.patches, banks: s.banks }));
      }
      expect(seen.size).toBe(usable ? 8 : 1); // no usable lane: every Take is the same Fallback_Starter
    });
  }
});
