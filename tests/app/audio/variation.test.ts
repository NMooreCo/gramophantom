// Unit tests for src/app/audio/variation.ts (scene-variations task 1.4).
import { describe, expect, it } from "vitest";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets.js";
import { emptyPattern } from "../../../src/app/audio/grid.js";
import { defaultPadSettings, emptyBank } from "../../../src/app/audio/padBank.js";
import type { FilledPad, PadBank } from "../../../src/app/audio/padBank.js";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary.js";
import { libraryOf } from "../../../src/app/audio/patchLibrary.js";
import type { SynthPart } from "../../../src/app/audio/rollNotes.js";
import { emptyScene, MAX_NAME } from "../../../src/app/audio/sceneModel.js";
import type { Scene } from "../../../src/app/audio/sceneModel.js";
import {
  ASPECT_BUDGET,
  ASPECTS,
  changeableAspects,
  nextVariationName,
  writeVariation,
} from "../../../src/app/audio/variation.js";
import type { Aspect, VariationInput } from "../../../src/app/audio/variation.js";

const LIBRARY = libraryOf([]);
const THEREMIN = "theremin-gramophone-moan";

function part(pitches: readonly number[], patchId = THEREMIN): SynthPart {
  return {
    patchId,
    volume: 80,
    mute: false,
    snapMode: "scale",
    bars: 1,
    notes: pitches.map((pitch, i) => ({ pitch, step: i * 4, length: 2, velocity: 96 })),
  };
}

const MELODY = (): SynthPart => part([64, 67, 69, 72]);
const BASS = (): SynthPart => part([36, 43, 36, 43]);

function sceneWith(name: string, parts: readonly SynthPart[]): Scene {
  return { ...emptyScene(name), parts };
}

function withHits(scene: Scene): Scene {
  const pattern = emptyPattern();
  (pattern[0] as boolean[])[0] = true;
  (pattern[1] as boolean[])[4] = true;
  return { ...scene, pattern };
}

function pad(label: string, start: number): FilledPad {
  return { slice: { lane: "voice", start, end: start + 1 }, settings: defaultPadSettings(), label };
}

function bankWith(filled: number): PadBank {
  const bank = emptyBank("b1", "Bank");
  const pads = bank.pads.map((p, i) => (i < filled ? pad(`P${i}`, i) : p));
  return { ...bank, pads };
}

function input(overrides: Partial<VariationInput> = {}): VariationInput {
  return {
    seed: 1,
    aspects: new Set<Aspect>(ASPECTS),
    strength: "clear",
    key: null,
    banks: [],
    library: LIBRARY,
    ...overrides,
  };
}

describe("nextVariationName (Requirements 1.4, 1.5)", () => {
  it("a single-letter base gives the letter and a number with no space", () => {
    expect(nextVariationName(emptyScene("A"), ["A"])).toBe("A2");
  });

  it("a worded base gives the word, a space and a number", () => {
    expect(nextVariationName(emptyScene("Verse"), ["Verse"])).toBe("Verse 2");
  });

  it("skips names already used", () => {
    expect(nextVariationName(emptyScene("A"), ["A", "A2", "A3"])).toBe("A4");
    expect(nextVariationName(emptyScene("Verse"), ["Verse", "Verse 2"])).toBe("Verse 3");
  });

  it("strips the number from a base that already carries one", () => {
    expect(nextVariationName(emptyScene("Verse 2"), ["Verse", "Verse 2"])).toBe("Verse 3");
    expect(nextVariationName(emptyScene("A2"), ["A", "A2"])).toBe("A3");
  });

  it("cuts a too-long result from the base and keeps the number", () => {
    const base = "x".repeat(MAX_NAME);
    const name = nextVariationName(emptyScene(base), [base]);
    expect(name.length).toBeLessThanOrEqual(MAX_NAME);
    expect(name).toBe(`${"x".repeat(MAX_NAME - 2)} 2`);
    const next = nextVariationName(emptyScene(base), [base, name]);
    expect(next.length).toBeLessThanOrEqual(MAX_NAME);
    expect(next.endsWith(" 3")).toBe(true);
  });

  it("keeps a two-digit number whole when the base is cut", () => {
    const base = "y".repeat(MAX_NAME);
    const taken = [base];
    let name = "";
    for (let i = 0; i < 9; i++) {
      name = nextVariationName(emptyScene(base), taken);
      taken.push(name);
    }
    expect(name.length).toBeLessThanOrEqual(MAX_NAME);
    expect(name.endsWith(" 10")).toBe(true);
  });

  it("a name made only of digits and spaces becomes Scene plus a number", () => {
    expect(nextVariationName(emptyScene("7"), ["7"])).toBe("Scene 2");
  });
});

describe("writeVariation refusal (Requirement 1.11)", () => {
  // The module exposes only { ok: false, reason: "no-change" }; the sentence belongs to the caller.
  it("refuses an empty Scene with every Aspect ticked", () => {
    for (let seed = 0; seed < 20; seed++) {
      expect(writeVariation(emptyScene("A"), input({ seed }))).toEqual({ ok: false, reason: "no-change" });
    }
  });

  it("refuses when no ticked Aspect can change", () => {
    const source = sceneWith("A", [MELODY()]);
    const out = writeVariation(source, input({ aspects: new Set<Aspect>(["bass", "drums", "pads"]) }));
    expect(out).toEqual({ ok: false, reason: "no-change" });
  });

  it("refuses Subtle with only Drums ticked, even when the roll has hits", () => {
    const source = withHits(emptyScene("A"));
    const out = writeVariation(source, input({ aspects: new Set<Aspect>(["drums"]), strength: "subtle" }));
    expect(out).toEqual({ ok: false, reason: "no-change" });
  });

  it("refuses when the only Patch of the engine is the part's own", () => {
    const patch = (FACTORY_PRESETS.find((f) => f.id === THEREMIN) as (typeof FACTORY_PRESETS)[number]).patch;
    const only: LibraryEntry[] = [{ id: "solo", patch, factory: false }];
    const source = sceneWith("A", [part([64, 67], "solo")]);
    const out = writeVariation(source, input({ aspects: new Set<Aspect>(["sound"]), library: only }));
    expect(out).toEqual({ ok: false, reason: "no-change" });
  });

  it("writes a different Scene when something can change", () => {
    const source = sceneWith("A", [MELODY(), BASS()]);
    const out = writeVariation(source, input());
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(JSON.stringify(out.scene.parts)).not.toBe(JSON.stringify(source.parts));
      expect(out.changed.size).toBeGreaterThan(0);
    }
  });
});

describe("changeableAspects (Requirement 2.5, 2.9)", () => {
  const clear = { strength: "clear" } as const;

  it("is empty for an empty Scene", () => {
    expect([...changeableAspects(emptyScene("A"), clear)]).toEqual([]);
  });

  it("omits melody when the Scene has no Melody_Part", () => {
    const set = changeableAspects(sceneWith("A", [BASS()]), clear);
    expect(set.has("melody")).toBe(false);
    expect(set.has("bass")).toBe(true);
  });

  it("omits bass when the Scene has no Bass_Part", () => {
    const set = changeableAspects(sceneWith("A", [MELODY()]), clear);
    expect(set.has("bass")).toBe(false);
    expect(set.has("melody")).toBe(true);
  });

  it("omits drums for an empty drum roll and offers them when it has hits", () => {
    expect(changeableAspects(emptyScene("A"), clear).has("drums")).toBe(false);
    expect(changeableAspects(withHits(emptyScene("A")), clear).has("drums")).toBe(true);
  });

  it("omits drums at Subtle even when the roll has hits", () => {
    expect(changeableAspects(withHits(emptyScene("A")), { strength: "subtle" }).has("drums")).toBe(false);
  });

  it("omits pads for an empty pad row", () => {
    expect(changeableAspects(emptyScene("A"), clear).has("pads")).toBe(false);
  });

  it("offers pads only when the bank has another filled Pad", () => {
    const source = { ...emptyScene("A"), padSteps: emptyScene("A").padSteps.map((_, i) => (i === 0 ? { bank: "b1", pad: 0 } : null)) };
    expect(changeableAspects(source, { ...clear, banks: [bankWith(1)] }).has("pads")).toBe(false);
    expect(changeableAspects(source, { ...clear, banks: [bankWith(2)] }).has("pads")).toBe(true);
  });

  it("omits sound when the part's engine has no alternative Patch", () => {
    const patch = (FACTORY_PRESETS.find((f) => f.id === THEREMIN) as (typeof FACTORY_PRESETS)[number]).patch;
    const only: LibraryEntry[] = [{ id: "solo", patch, factory: false }];
    const source = sceneWith("A", [part([64, 67], "solo")]);
    expect(changeableAspects(source, { ...clear, library: only }).has("sound")).toBe(false);
    expect(changeableAspects(source, { ...clear, library: LIBRARY }).has("sound")).toBe(false); // "solo" is not in this library
    expect(changeableAspects(sceneWith("A", [MELODY()]), { ...clear, library: LIBRARY }).has("sound")).toBe(true);
  });
});

describe("Subtle Aspect_Budget of 1 (Requirements 2.12, 2.14)", () => {
  it("budgets are 1, 2 and 5", () => {
    expect(ASPECT_BUDGET).toEqual({ subtle: 1, clear: 2, bold: 5 });
  });

  it("changes exactly one Aspect and never the drums, for many Seeds", () => {
    const source = withHits(sceneWith("A", [MELODY(), BASS()]));
    for (let seed = 0; seed < 60; seed++) {
      const out = writeVariation(source, input({ seed, strength: "subtle" }));
      expect(out.ok).toBe(true);
      if (out.ok) {
        expect(out.changed.size).toBe(1);
        expect(out.changed.has("drums")).toBe(false);
        expect(JSON.stringify(out.scene.pattern)).toBe(JSON.stringify(source.pattern));
      }
    }
  });

  it("changes no more than two Aspects at Clear", () => {
    const source = withHits(sceneWith("A", [MELODY(), BASS()]));
    for (let seed = 0; seed < 60; seed++) {
      const out = writeVariation(source, input({ seed, strength: "clear" }));
      if (out.ok) expect(out.changed.size).toBeLessThanOrEqual(2);
    }
  });
});
