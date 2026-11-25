// Feature: song-builder, Property 37: Scene duplicate-then-clear preserves the original
// **Validates: Requirements 2.14**
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  SCENE_SLOTS,
  clearScene,
  duplicateScene,
  firstEmptySlot,
  isEmptyScene,
} from "../../src/app/audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../src/app/audio/sceneModel.js";
import { scene } from "./generators.js";

const clone = <T>(v: T): T => structuredClone(v);

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;
const mutableClone = (s: Scene): DeepMutable<Scene> => structuredClone(s) as unknown as DeepMutable<Scene>;

const nonEmptyScene = scene().filter((s) => !isEmptyScene(s));

const slotsWithOneEmpty = fc
  .tuple(fc.integer({ min: 0, max: SCENE_SLOTS - 1 }), fc.array(nonEmptyScene, { minLength: SCENE_SLOTS, maxLength: SCENE_SLOTS }))
  .map(([empty, fill]) => ({
    empty,
    slots: fill.map((s, i): SceneSlot => (i === empty ? null : s)),
  }));

describe("P37 scene duplicate-then-clear preserves the original", () => {
  it("duplicating into the one empty slot then clearing the copy leaves the original deep-equal", () => {
    fc.assert(
      fc.property(scene(), slotsWithOneEmpty, (original, { empty, slots }) => {
        const before = clone(original);
        const target = firstEmptySlot(slots);
        expect(target).toBe(empty);

        const next: SceneSlot[] = [...slots];
        next[target] = duplicateScene(original);
        expect(next[target]).toEqual(original);

        next[target] = clearScene(next[target] as Scene);
        expect(original).toEqual(before);
        expect(next[target]).toEqual(clearScene(original));
      }),
      { numRuns: 200 },
    );
  });

  it("the copy is not aliased: mutating a deep-cloned view of it leaves the original untouched", () => {
    fc.assert(
      fc.property(scene(), (original) => {
        const before = clone(original);
        const copy = duplicateScene(original);
        expect(copy).toEqual(original);

        const view = mutableClone(copy);
        view.name = "mutated";
        for (const l of Object.values(view.lanes) as { mute: boolean }[]) l.mute = !l.mute;
        for (const row of view.pattern) for (let i = 0; i < row.length; i++) row[i] = !row[i];
        for (let i = 0; i < view.padSteps.length; i++) view.padSteps[i] = view.padSteps[i] === null ? { bank: "b1", pad: 0 } : null;
        for (const p of view.parts) for (const n of p.notes) n.pitch += 1;

        expect(original).toEqual(before);

        // Mutating the real copy in place must not reach the original either.
        const mutableCopy = copy as unknown as { name: string; pattern: boolean[][]; padSteps: ({ bank: string; pad: number } | null)[]; lanes: Record<string, { mute: boolean }>; parts: { notes: { pitch: number }[] }[] };
        mutableCopy.name = "mutated";
        for (const row of mutableCopy.pattern) for (let i = 0; i < row.length; i++) row[i] = !row[i];
        for (let i = 0; i < mutableCopy.padSteps.length; i++) mutableCopy.padSteps[i] = { bank: "b1", pad: 0 };
        for (const l of Object.values(mutableCopy.lanes)) l.mute = !l.mute;
        for (const p of mutableCopy.parts) for (const n of p.notes) n.pitch += 1;
        expect(original).toEqual(before);
      }),
      { numRuns: 200 },
    );
  });
});
