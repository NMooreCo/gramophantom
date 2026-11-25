// song-shelf task 4.5: the Variant_Table, the preset ids a plan names, and 8 distinct Takes on the golden inputs.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets";
import { buildStarter } from "../../../src/app/audio/starter";
import type { StarterInput } from "../../../src/app/audio/starter";
import { TAKE_MAX_BARS, TAKE_MAX_SECTIONS, TAKE_PRESET_IDS, variantTable } from "../../../src/app/audio/starterTake";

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

describe("take preset ids", () => {
  it("every id a plan can name is a Factory_Preset", () => {
    const known = new Set(FACTORY_PRESETS.map((f) => f.id));
    for (const id of TAKE_PRESET_IDS) expect(known.has(id), id).toBe(true);
  });
});

describe("Takes 1 to 8 on the golden inputs", () => {
  for (const c of golden.cases) {
    it(`${c.name}: 8 distinct Arrangements`, () => {
      const seen = new Set<string>();
      for (let take = 1; take <= 8; take++) {
        const s = buildStarter({ ...c.input, take });
        seen.add(JSON.stringify({ scenes: s.scenes, song: s.song, patches: s.patches, banks: s.banks }));
      }
      expect(seen.size).toBe(8);
    });
  }
});
