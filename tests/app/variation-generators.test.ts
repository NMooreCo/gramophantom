// Sanity check for the scene-variations generators (spec: scene-variations, task 1.2).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { libraryOf } from "../../src/app/audio/patchLibrary.js";
import { validatePadBank } from "../../src/app/audio/padBank.js";
import { validatePatch } from "../../src/app/audio/patchSchema.js";
import { validateProject } from "../../src/app/audio/projectSchema.js";
import { validateScene } from "../../src/app/audio/sceneModel.js";
import type { Scene } from "../../src/app/audio/sceneModel.js";
import { BASS_RANGE, MELODY_RANGE } from "../../src/app/audio/starter.js";
import { ENGINE_KINDS } from "../../src/app/audio/synthParams/types.js";
import { padBanks } from "./generators.js";
import {
  fcRecordKey,
  fcScene,
  fcSlotLayout,
  fcSong,
  fcSongWithRepeats,
  fcVariationInput,
  projectAround,
} from "./variation-generators.js";
import { isEmptyScene } from "../../src/app/audio/sceneModel.js";

const runs = { numRuns: 100 };
const sample = <T>(arb: fc.Arbitrary<T>, n = 300): T[] => fc.sample(arb, { numRuns: n, seed: 20260101 });

const median = (s: Scene, i: number): number => {
  const p = s.parts[i]!.notes.map((n) => n.pitch).sort((a, b) => a - b);
  return p[Math.floor((p.length - 1) / 2)]!;
};

describe("scene-variations generators", () => {
  it("fcScene() is valid", () => {
    fc.assert(fc.property(fcScene(), (s) => { expect(validateScene(s)).toEqual(s); }), runs);
  }, 60000);

  it("fcVariationInput() has valid banks and Patches, and wraps in a valid Project", () => {
    fc.assert(
      fc.property(fcVariationInput(), ({ source, input, guests, embedded }) => {
        expect(validateScene(source)).toEqual(source);
        input.banks.forEach((b) => expect(validatePadBank(b)).not.toBeNull());
        input.library.forEach((e) => expect(validatePatch(e.patch).ok).toBe(true));
        embedded.forEach((e) => expect(validatePatch(e.patch).ok).toBe(true));
        const p = projectAround({
          scenes: [source],
          song: [{ sceneIndex: 0, bars: 4 }],
          banks: input.banks,
          guests,
          library: input.library,
          embedded,
        });
        const r = validateProject(JSON.parse(JSON.stringify(p)));
        expect(r.ok).toBe(true);
      }),
      runs,
    );
  }, 60000);

  it("fcRecordKey() gives null and keys", () => {
    const keys = sample(fcRecordKey());
    expect(keys.some((k) => k === null)).toBe(true);
    expect(keys.some((k) => k !== null)).toBe(true);
  });

  it("fcSlotLayout() mixes empty and occupied slots and fits a Project", () => {
    const layouts = sample(fcSlotLayout(), 100);
    const flat = layouts.flat();
    expect(flat.some((s) => s === null)).toBe(true);
    expect(flat.some((s) => s !== null && isEmptyScene(s))).toBe(true);
    expect(flat.some((s) => s !== null && !isEmptyScene(s))).toBe(true);
    for (const slots of layouts.slice(0, 40)) {
      expect(slots).toHaveLength(8);
      const [banks] = sample(padBanks(), 1);
      const r = validateProject(JSON.parse(JSON.stringify(projectAround({ scenes: slots, song: [], banks: banks! }))));
      expect(r.ok).toBe(true);
    }
  });

  it("fcSong() and fcSongWithRepeats() hold Repeated_Sections", () => {
    const hasRepeat = (s: readonly { sceneIndex: number }[]): boolean =>
      s.some((x, i) => s.findIndex((y) => y.sceneIndex === x.sceneIndex) < i);
    expect(sample(fcSong(), 100).some(hasRepeat)).toBe(true);
    expect(sample(fcSong(), 100).some((s) => !hasRepeat(s))).toBe(true);
    for (const { slots, song } of sample(fcSongWithRepeats(), 100)) {
      expect(hasRepeat(song)).toBe(true);
      expect(song.length).toBeLessThanOrEqual(8);
      expect(slots).toHaveLength(8);
    }
  });

  it("covers the shapes the design lists across 200 cases", () => {
    const cases = sample(fcVariationInput(), 200);
    const scenes = cases.map((c) => c.source);
    expect(scenes.some((s) => s.parts.length === 0)).toBe(true);
    const neither = scenes.some((s) =>
      s.parts.some((p, i) => p.notes.length > 0 && median(s, i) < MELODY_RANGE.min && median(s, i) > BASS_RANGE.max),
    );
    expect(neither).toBe(true);
    // A cell into a bank with exactly one filled Pad.
    expect(
      cases.some((c) =>
        c.source.padSteps.some((cell) => {
          const b = c.input.banks.find((x) => x.id === cell?.bank);
          return b !== undefined && b.pads.filter((p) => p !== null).length === 1 && b.pads[cell!.pad] !== null;
        }),
      ),
    ).toBe(true);
    // Synth_Parts of every Engine_Kind.
    const engines = new Set<string>();
    for (const c of cases) {
      for (const p of c.source.parts) {
        const e = libraryOf([]).concat(c.input.library).find((x) => x.id === p.patchId);
        if (e !== undefined) engines.add(e.patch.engine);
      }
    }
    expect([...engines].sort()).toEqual([...ENGINE_KINDS].sort());
    // Guest_Entry-backed Pads, and a Patch that only the Project holds.
    expect(cases.some((c) => c.guests.length > 0)).toBe(true);
    expect(cases.some((c) => c.source.parts.some((p) => !c.input.library.some((e) => e.id === p.patchId)))).toBe(true);
  }, 60000);
});
