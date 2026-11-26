// useVariations (scene-variations task 2.3), run in the small hook renderer of tests/app/renderHook.ts (as the
// P119 test does), over a stand-in for the Scenes and the Project that keeps real state. The reason strings are
// asserted twice: against the exported constants and against the exact text of the requirements, as literals.
import { describe, expect, it } from "vitest";
import { libraryOf } from "../../../src/app/audio/patchLibrary.js";
import type { SynthPart } from "../../../src/app/audio/rollNotes.js";
import { emptyPattern } from "../../../src/app/audio/grid.js";
import { emptyScene, SCENE_SLOTS } from "../../../src/app/audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../../src/app/audio/sceneModel.js";
import type { Song } from "../../../src/app/audio/songTimeline.js";
import type { Aspect } from "../../../src/app/audio/variation.js";
import {
  ANOTHER_EDITED_REASON,
  ANOTHER_FAILED_MESSAGE,
  EMPTY_SOURCE_REASON,
  FULL_REASON,
  NO_CHANGE_MESSAGE,
  NO_REPEATS_REASON,
  SUBTLE_DRUMS_REASON,
  useVariations,
} from "../../../src/app/screens/SeanceTable/useVariations.js";
import type { UseVariations } from "../../../src/app/screens/SeanceTable/useVariations.js";
import { renderHook } from "../renderHook.js";
import type { Rendered } from "../renderHook.js";

const THEREMIN = "theremin-gramophone-moan";

function part(pitches: readonly number[]): SynthPart {
  return {
    patchId: THEREMIN,
    volume: 80,
    mute: false,
    snapMode: "scale",
    bars: 1,
    notes: pitches.map((pitch, i) => ({ pitch, step: i * 4, length: 2, velocity: 96 })),
  };
}

/** A Scene with a melody part, a bass part and two drum hits: every Aspect but Pads can change. */
function content(name: string): Scene {
  const pattern = emptyPattern();
  (pattern[0] as boolean[])[0] = true;
  (pattern[1] as boolean[])[4] = true;
  return { ...emptyScene(name), pattern, parts: [part([64, 67, 69, 72]), part([36, 43, 36, 43])] };
}

/** A Scene with a melody part only: nothing to change for "Drums". */
function melodyOnly(name: string): Scene {
  return { ...emptyScene(name), parts: [part([64, 67, 69, 72])] };
}

const padded = (slots: readonly SceneSlot[]): SceneSlot[] => {
  const out = [...slots];
  while (out.length < SCENE_SLOTS) out.push(null);
  return out;
};

interface Harness {
  hook: Rendered<UseVariations>;
  slots: SceneSlot[];
  song: Song;
  selected: number;
  said: string[];
  focused: number[];
  applied: Array<[Scene, number]>;
  songWrites: number;
  failScenes: boolean;
}

function setup(initial: readonly SceneSlot[], opts: { song?: Song; selected?: number } = {}): Harness {
  const h = {
    slots: padded(initial),
    song: opts.song ?? [{ sceneIndex: 0, bars: 4 }],
    selected: opts.selected ?? 0,
    said: [] as string[],
    focused: [] as number[],
    applied: [] as Array<[Scene, number]>,
    songWrites: 0,
    failScenes: false,
  } as Harness;
  const library = libraryOf([]);
  h.hook = renderHook(() =>
    useVariations({
      scenes: {
        slots: h.slots,
        selected: h.selected,
        applyNow: (scene: Scene, index: number) => {
          h.applied.push([scene, index]);
          h.selected = index;
        },
      } as never,
      project: {
        song: h.song,
        loadId: 0,
        library,
        banks: [],
        currentProject: () => ({ patches: [] }),
        setScenes: (f: SceneSlot[] | ((p: SceneSlot[]) => SceneSlot[])) => {
          if (h.failScenes) throw new Error("write failed");
          h.slots = typeof f === "function" ? f(h.slots) : f;
        },
        setSong: (s: Song) => {
          h.songWrites += 1;
          h.song = s;
        },
      } as never,
      recordId: "rec-1",
      recordKey: null,
      focusSceneTab: (i) => h.focused.push(i),
      announce: (m) => h.said.push(m),
    }),
  );
  return h;
}

const press = (h: Harness, f: (v: UseVariations) => void): void => h.hook.act(() => f(h.hook.current));
/** Forces a render after the stand-in state was changed from outside the hook (an edit made on the table). */
const refresh = (h: Harness): void => press(h, (v) => v.setStrength(v.strength));
const json = (v: unknown): string => JSON.stringify(v);

describe("disabled reasons (Requirements 1.6, 1.7, 2.15, 4.7, 5.6, 5.7)", () => {
  it("the exported constants hold the exact requirement text", () => {
    expect(FULL_REASON).toBe("All 8 scenes are in use. Clear or delete one to make room.");
    expect(EMPTY_SOURCE_REASON).toBe("This scene is empty. There is nothing to vary.");
    expect(SUBTLE_DRUMS_REASON).toBe("Subtle keeps the rhythm, so it can't change the drums. Choose Clear or Bold.");
    expect(NO_CHANGE_MESSAGE).toBe("Nothing to change with these choices. Tick more, or choose a stronger Strength.");
    expect(ANOTHER_EDITED_REASON).toBe("Another works on a variation you have not edited yet.");
    expect(NO_REPEATS_REASON).toBe("No scene repeats in this song.");
  });

  it("1.6: all eight slots in use disables Write with the full-slots reason", () => {
    const h = setup(Array.from({ length: SCENE_SLOTS }, (_, i) => content(`S${i}`)));
    expect(h.hook.current.writeDisabledReason).toBe("All 8 scenes are in use. Clear or delete one to make room.");
    press(h, (v) => v.onWrite());
    expect(h.said).toEqual([]);
    expect(h.slots.map((s) => s?.name)).toEqual(Array.from({ length: SCENE_SLOTS }, (_, i) => `S${i}`));
  });

  it("1.7: an empty Source_Scene disables Write with the empty-scene reason", () => {
    const h = setup([emptyScene("A")]);
    expect(h.hook.current.writeDisabledReason).toBe("This scene is empty. There is nothing to vary.");
    press(h, (v) => v.onWrite());
    expect(h.said).toEqual([]);
    expect(h.hook.current.canUndo).toBe(false);
  });

  it("1.7: an empty slot (null) as the source also reads as empty", () => {
    const h = setup([content("A")], { selected: 3 });
    expect(h.hook.current.writeDisabledReason).toBe("This scene is empty. There is nothing to vary.");
  });

  it("2.15: Subtle with only Drums ticked disables Write with the rhythm reason", () => {
    const h = setup([content("A")]);
    expect(h.hook.current.writeDisabledReason).toBe("");
    press(h, (v) => {
      v.setStrength("subtle");
      v.setAspects(new Set<Aspect>(["drums"]));
    });
    expect(h.hook.current.writeDisabledReason).toBe(
      "Subtle keeps the rhythm, so it can't change the drums. Choose Clear or Bold.",
    );
    press(h, (v) => v.onWrite());
    expect(h.said).toEqual([]);
    expect(h.slots[1]).toBeNull();
    // Subtle with Drums and another Aspect ticked is allowed.
    press(h, (v) => v.setAspects(new Set<Aspect>(["drums", "melody"])));
    expect(h.hook.current.writeDisabledReason).toBe("");
  });

  it("1.6 takes precedence over 1.7 when both hold", () => {
    const slots = Array.from({ length: SCENE_SLOTS }, (_, i) => (i === 0 ? emptyScene("A") : content(`S${i}`)));
    // Slot 0 is an empty Scene, so it is a free slot: the pool is not full. Fill it to make the pool full.
    const h = setup(slots);
    expect(h.hook.current.writeDisabledReason).toBe("This scene is empty. There is nothing to vary.");
    const full = setup(slots.map((s, i) => (i === 0 ? content("A") : s)), { selected: 0 });
    expect(full.hook.current.writeDisabledReason).toBe("All 8 scenes are in use. Clear or delete one to make room.");
  });

  it("4.7: editing the Variation's slot disables Another with the edited reason", () => {
    const h = setup([content("A")]);
    expect(h.hook.current.anotherDisabledReason).toBe("");
    press(h, (v) => v.onWrite());
    expect(h.hook.current.canAnother).toBe(true);
    expect(h.hook.current.anotherDisabledReason).toBe("");
    h.slots[1] = { ...(h.slots[1] as Scene), name: "Edited" };
    refresh(h);
    expect(h.hook.current.canAnother).toBe(false);
    expect(h.hook.current.anotherDisabledReason).toBe("Another works on a variation you have not edited yet.");
    const before = json(h.slots);
    press(h, (v) => v.onAnother());
    expect(json(h.slots)).toBe(before);
  });

  it("4.7: editing the Source_Scene also disables Another", () => {
    const h = setup([content("A")]);
    press(h, (v) => v.onWrite());
    h.slots[0] = { ...(h.slots[0] as Scene), parts: [part([60, 62])] };
    refresh(h);
    expect(h.hook.current.canAnother).toBe(false);
    expect(h.hook.current.anotherDisabledReason).toBe("Another works on a variation you have not edited yet.");
  });

  it("5.6: a Song with no Repeated_Section disables Vary the repeats", () => {
    const h = setup([content("A"), content("B")], {
      song: [
        { sceneIndex: 0, bars: 4 },
        { sceneIndex: 1, bars: 4 },
      ],
    });
    expect(h.hook.current.repeatDisabledReason).toBe("No scene repeats in this song.");
    press(h, (v) => v.onRepeatPass());
    expect(h.said).toEqual([]);
    expect(h.songWrites).toBe(0);
    expect(h.hook.current.canUndo).toBe(false);
  });

  it("5.7: a repeating Song with no free slot disables Vary the repeats with the full-slots reason", () => {
    const h = setup(Array.from({ length: SCENE_SLOTS }, (_, i) => content(`S${i}`)), {
      song: [
        { sceneIndex: 0, bars: 4 },
        { sceneIndex: 0, bars: 4 },
      ],
    });
    expect(h.hook.current.repeatDisabledReason).toBe("All 8 scenes are in use. Clear or delete one to make room.");
    press(h, (v) => v.onRepeatPass());
    expect(h.said).toEqual([]);
    expect(h.songWrites).toBe(0);
  });
});

describe("Write a variation (Requirements 1.2, 1.3, 1.9, 1.10, 1.11)", () => {
  it("writes into firstEmptySlot, selects it, focuses its tab and announces once", () => {
    const h = setup([content("Verse"), content("Chorus"), emptyScene("C"), null]);
    const before = json(h.slots);
    press(h, (v) => v.onWrite());
    // Slot 2 holds an empty Scene, which counts as free.
    expect(h.slots[2]?.name).toBe("Verse 2");
    expect(json(h.slots[2])).not.toBe(json(h.slots[0]));
    expect(h.selected).toBe(2);
    expect(h.applied).toHaveLength(1);
    expect(h.applied[0]?.[1]).toBe(2);
    expect(h.applied[0]?.[0].name).toBe("Verse 2");
    expect(h.focused).toEqual([2]);
    expect(h.said).toEqual(["Verse 2 written into scene C from scene A. Undo is available."]);
    // Source and every other slot are untouched; the Song is not written.
    expect(json([h.slots[0], h.slots[1], ...h.slots.slice(3)])).toBe(json([JSON.parse(before)[0], JSON.parse(before)[1], ...JSON.parse(before).slice(3)]));
    expect(h.songWrites).toBe(0);
    expect(h.hook.current.canUndo).toBe(true);
    expect(h.hook.current.undoLabel).toBe("write");
    expect(h.hook.current.canAnother).toBe(true);
  });

  it("names a letter-named Source_Scene with no space", () => {
    const h = setup([content("A")]);
    press(h, (v) => v.onWrite());
    expect(h.slots[1]?.name).toBe("A2");
    expect(h.said).toEqual(["A2 written into scene B from scene A. Undo is available."]);
  });

  it("names the Source_Scene in sourceLabel", () => {
    const h = setup([content("A"), content("Verse")]);
    expect(h.hook.current.sourceLabel).toBe("Scene A");
    h.selected = 1;
    refresh(h);
    expect(h.hook.current.sourceLabel).toBe("Scene B, Verse");
  });

  it("1.9: Undo after a write empties the slot, restores the selection and announces once", () => {
    const h = setup([content("A")]);
    press(h, (v) => v.onWrite());
    h.said.length = 0;
    press(h, (v) => v.onUndo());
    expect(h.slots[1]).toBeNull();
    expect(h.selected).toBe(0);
    expect(h.applied[h.applied.length - 1]?.[0].name).toBe("A");
    expect(h.focused[h.focused.length - 1]).toBe(0);
    expect(h.said).toEqual(["Undid the variation. Scene B is empty again."]);
    expect(h.hook.current.canUndo).toBe(false);
    expect(h.hook.current.canAnother).toBe(false);
  });

  it("1.11: a refusal writes nothing, shows and announces the reason once, and keeps the Undo entry", () => {
    const h = setup([melodyOnly("A")]);
    press(h, (v) => v.setAspects(new Set<Aspect>(["drums"])));
    expect(h.hook.current.writeDisabledReason).toBe("");
    press(h, (v) => v.onWrite());
    expect(h.slots[1]).toBeNull();
    expect(h.hook.current.notice).toBe("Nothing to change with these choices. Tick more, or choose a stronger Strength.");
    expect(h.said).toEqual(["Nothing to change with these choices. Tick more, or choose a stronger Strength."]);
    expect(h.applied).toEqual([]);
    expect(h.hook.current.canUndo).toBe(false);

    // With an Undo entry in place, a refusal leaves it as it was.
    press(h, (v) => v.setAspects(new Set<Aspect>(["melody"])));
    press(h, (v) => v.onWrite());
    expect(h.hook.current.undoLabel).toBe("write");
    press(h, (v) => v.setAspects(new Set<Aspect>(["drums"])));
    h.said.length = 0;
    press(h, (v) => v.onWrite());
    expect(h.hook.current.notice).toBe(NO_CHANGE_MESSAGE);
    expect(h.hook.current.canUndo).toBe(true);
    expect(h.hook.current.undoLabel).toBe("write");
    expect(h.said).toEqual(["Nothing to change with these choices. Tick more, or choose a stronger Strength."]);
  });

  it("a later action clears the notice", () => {
    const h = setup([melodyOnly("A")]);
    press(h, (v) => v.setAspects(new Set<Aspect>(["drums"])));
    press(h, (v) => v.onWrite());
    expect(h.hook.current.notice).not.toBe("");
    press(h, (v) => v.setAspects(new Set<Aspect>(["melody"])));
    press(h, (v) => v.onWrite());
    expect(h.hook.current.notice).toBe("");
  });
});

describe("Another (Requirements 4.1 to 4.6)", () => {
  it("is not available before a Variation exists", () => {
    const h = setup([content("A")]);
    expect(h.hook.current.canAnother).toBe(false);
    press(h, (v) => v.onAnother());
    expect(h.said).toEqual([]);
    expect(h.slots[1]).toBeNull();
  });

  it("overwrites the same slot, keeps the name and the Source_Scene, and records one Undo entry", () => {
    const h = setup([content("A")]);
    press(h, (v) => v.onWrite());
    const first = json(h.slots[1]);
    const source = json(h.slots[0]);
    h.said.length = 0;
    press(h, (v) => v.onAnother());
    expect(h.slots[1]?.name).toBe("A2");
    expect(json(h.slots[1])).not.toBe(first);
    expect(json(h.slots[1])).not.toBe(source);
    expect(json(h.slots[0])).toBe(source);
    expect(h.slots.filter((s) => s !== null)).toHaveLength(2);
    expect(h.selected).toBe(1);
    expect(h.focused[h.focused.length - 1]).toBe(1);
    expect(h.said).toEqual(["A2 re-rolled in scene B. Undo is available."]);
    expect(h.hook.current.canUndo).toBe(true);
    expect(h.hook.current.undoLabel).toBe("another");
    expect(h.hook.current.canAnother).toBe(true);
  });

  it("Undo after Another restores the prior Variation, and Undo is then spent (single level)", () => {
    const h = setup([content("A")]);
    press(h, (v) => v.onWrite());
    const first = json(h.slots[1]);
    press(h, (v) => v.onAnother());
    h.said.length = 0;
    press(h, (v) => v.onUndo());
    expect(json(h.slots[1])).toBe(first);
    expect(h.selected).toBe(1);
    expect(h.said).toEqual(["Undid another of scene B. The earlier variation is back."]);
    expect(h.hook.current.canUndo).toBe(false);
    // The re-roll record is back to the written Variation, so Another still works.
    expect(h.hook.current.canAnother).toBe(true);
    press(h, (v) => v.onUndo());
    expect(json(h.slots[1])).toBe(first);
  });

  it("Undo after a fresh write empties the slot even after an earlier Another was undone", () => {
    const h = setup([content("A"), null]);
    press(h, (v) => v.onWrite());
    press(h, (v) => v.onAnother());
    press(h, (v) => v.onUndo());
    // A second fresh write goes into the next free slot, and one Undo empties exactly that slot.
    h.selected = 0;
    refresh(h);
    press(h, (v) => v.onWrite());
    expect(h.slots[2]).not.toBeNull();
    press(h, (v) => v.onUndo());
    expect(h.slots[2]).toBeNull();
    expect(h.slots[1]).not.toBeNull();
  });

  it("1.11 on Another: a refusal shows the reason and leaves the slot and the Undo entry as they were", () => {
    const h = setup([content("A")]);
    press(h, (v) => v.onWrite());
    const written = json(h.slots);
    // No Pad_Bank and no pad-step cells, so "Pads" alone has nothing to change.
    press(h, (v) => v.setAspects(new Set<Aspect>(["pads"])));
    h.said.length = 0;
    press(h, (v) => v.onAnother());
    expect(json(h.slots)).toBe(written);
    expect(h.hook.current.notice).toBe("Nothing to change with these choices. Tick more, or choose a stronger Strength.");
    expect(h.said).toEqual(["Nothing to change with these choices. Tick more, or choose a stronger Strength."]);
    expect(h.hook.current.undoLabel).toBe("write");
    expect(h.hook.current.canAnother).toBe(true);
  });

  it("4.6: a failed re-roll keeps the slot, the selection and the Undo entry, and Another stays enabled", () => {
    const h = setup([content("A")]);
    press(h, (v) => v.onWrite());
    const written = json(h.slots);
    h.selected = 0;
    h.said.length = 0;
    h.failScenes = true;
    press(h, (v) => v.onAnother());
    h.failScenes = false;
    expect(json(h.slots)).toBe(written);
    expect(h.selected).toBe(0);
    expect(h.hook.current.notice).toBe("The variation could not be re-rolled.");
    expect(ANOTHER_FAILED_MESSAGE).toBe("The variation could not be re-rolled.");
    expect(h.said).toEqual(["The variation could not be re-rolled."]);
    expect(h.hook.current.undoLabel).toBe("write");
    expect(h.hook.current.canAnother).toBe(true);
  });
});

describe("Vary the repeats (Requirements 5.3, 5.5, 5.8, 5.9, 5.11)", () => {
  const SONG: Song = [
    { sceneIndex: 0, bars: 4 },
    { sceneIndex: 1, bars: 8, overrides: { drumsOff: true } },
    { sceneIndex: 0, bars: 4 },
    { sceneIndex: 1, bars: 8, overrides: { drumsOff: true } },
  ];

  it("varies each later repeat into its own free slot and leaves the first occurrence alone", () => {
    const h = setup([content("A"), content("B")], { song: SONG });
    const a = json(h.slots[0]);
    const b = json(h.slots[1]);
    press(h, (v) => v.onRepeatPass());
    expect(json(h.slots[0])).toBe(a);
    expect(json(h.slots[1])).toBe(b);
    expect(h.song.map((s) => s.sceneIndex)).toEqual([0, 1, 2, 3]);
    expect(h.slots[2]).not.toBeNull();
    expect(h.slots[3]).not.toBeNull();
    expect(json(h.slots[2])).not.toBe(a);
    expect(json(h.slots[3])).not.toBe(b);
    expect(h.slots[2]?.name).toBe("A2");
    expect(h.slots[3]?.name).toBe("B2");
    // Bars, overrides and Section count are kept.
    expect(h.song.map((s) => s.bars)).toEqual([4, 8, 4, 8]);
    expect(h.song[1]?.overrides).toEqual({ drumsOff: true });
    expect(h.song[3]?.overrides).toEqual({ drumsOff: true });
    expect(h.said).toEqual(["Varied 2 repeats. Undo is available."]);
    expect(h.songWrites).toBe(1);
    expect(h.hook.current.canUndo).toBe(true);
    expect(h.hook.current.undoLabel).toBe("repeat pass");
  });

  it("announces the singular for one repeat", () => {
    const h = setup([content("A")], {
      song: [
        { sceneIndex: 0, bars: 4 },
        { sceneIndex: 0, bars: 4 },
      ],
    });
    press(h, (v) => v.onRepeatPass());
    expect(h.said).toEqual(["Varied 1 repeat. Undo is available."]);
    expect(h.song.map((s) => s.sceneIndex)).toEqual([0, 1]);
  });

  it("5.5: with too few free slots, varies the earliest repeats and announces Varied n of m", () => {
    // Slots 2 to 6 hold content that no Section plays, so only slot 7 is free.
    const slots: SceneSlot[] = [content("A"), content("B"), content("C"), content("D"), content("E"), content("F"), content("G"), null];
    const h = setup(slots, { song: SONG });
    press(h, (v) => v.onRepeatPass());
    expect(h.song.map((s) => s.sceneIndex)).toEqual([0, 1, 7, 1]);
    expect(h.slots[7]).not.toBeNull();
    expect(h.said).toEqual(["Varied 1 of 2 repeats. No free scenes left. Undo is available."]);
  });

  it("announces Varied n of m when a repeat cannot be varied (an empty Scene), per notes.md Task 2.1", () => {
    const h = setup([content("A"), emptyScene("B")], { song: SONG });
    press(h, (v) => v.onRepeatPass());
    expect(h.song.map((s) => s.sceneIndex)).toEqual([0, 1, 2, 1]);
    expect(h.said).toEqual(["Varied 1 of 2 repeats. No free scenes left. Undo is available."]);
  });

  it("a pass that varies nothing writes nothing, shows the no-change text and keeps the Undo entry", () => {
    const h = setup([melodyOnly("A")], {
      song: [
        { sceneIndex: 0, bars: 4 },
        { sceneIndex: 0, bars: 4 },
      ],
    });
    press(h, (v) => v.setAspects(new Set<Aspect>(["drums"])));
    press(h, (v) => v.onRepeatPass());
    expect(h.slots.filter((s) => s !== null)).toHaveLength(1);
    expect(h.songWrites).toBe(0);
    expect(h.hook.current.notice).toBe("Nothing to change with these choices. Tick more, or choose a stronger Strength.");
    expect(h.said).toEqual(["Nothing to change with these choices. Tick more, or choose a stronger Strength."]);
    expect(h.hook.current.canUndo).toBe(false);
  });

  it("5.8: one Undo restores every slot and the Song, and announces it once", () => {
    const h = setup([content("A"), content("B")], { song: SONG });
    const slotsBefore = json(h.slots);
    const songBefore = json(h.song);
    press(h, (v) => v.onRepeatPass());
    h.said.length = 0;
    press(h, (v) => v.onUndo());
    expect(json(h.slots)).toBe(slotsBefore);
    expect(json(h.song)).toBe(songBefore);
    expect(h.said).toEqual(["Undid the repeat pass. Your scenes and song are back."]);
    expect(h.hook.current.canUndo).toBe(false);
  });
});
