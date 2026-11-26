// Shared fast-check generators for scene-variations (spec: scene-variations, task 1.2).
// Built on tests/app/generators.ts. Every Scene, Pad_Bank and Patch passes the App's own validators;
// `projectAround` builds a Project that passes `validateProject` (checked in variation-generators.test.ts).
// No generator here holds a slur or offensive string.
import fc from "fast-check";
import { FACTORY_PRESETS } from "../../src/app/audio/factoryPresets.js";
import type { GuestEntry } from "../../src/app/audio/guestEntry.js";
import { DEFAULT_MIX } from "../../src/app/audio/deskModel.js";
import { ends } from "./ends-arbitraries.js";
import { DEFAULT_ENDS } from "../../src/app/audio/songEnds.js";
import type { Ends } from "../../src/app/audio/songEnds.js";
import { DRUM_VOICES, STEPS } from "../../src/app/audio/grid.js";
import type { LibraryEntry } from "../../src/app/audio/patchLibrary.js";
import { libraryOf } from "../../src/app/audio/patchLibrary.js";
import type { PadBank } from "../../src/app/audio/padBank.js";
import { validatePadBank } from "../../src/app/audio/padBank.js";
import type { PadRef } from "../../src/app/audio/padStepRow.js";
import type { Patch } from "../../src/app/audio/patchSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import type { RecordKey } from "../../src/app/audio/recordKey.js";
import type { RollNote, SynthPart } from "../../src/app/audio/rollNotes.js";
import { emptyScene, isEmptyScene, SCENE_LETTERS, validateScene } from "../../src/app/audio/sceneModel.js";
import type { Scene, SceneSlot } from "../../src/app/audio/sceneModel.js";
import type { Song } from "../../src/app/audio/songTimeline.js";
import { BASS_RANGE, MELODY_RANGE } from "../../src/app/audio/starter.js";
import { ASPECTS } from "../../src/app/audio/variation.js";
import type { Aspect, Strength, VariationInput } from "../../src/app/audio/variation.js";
import {
  GUEST_POOL,
  guestEntry,
  padRef,
  padSettings,
  padSlice,
  patch,
  recordKey,
  song,
} from "./generators.js";

const finite = { noNaN: true, noDefaultInfinity: true } as const;
const FACTORY_IDS: readonly string[] = FACTORY_PRESETS.map((f) => f.id);
const ORPHAN_ID = "embedded-0";
const word = fc.stringMatching(/^[a-z0-9]{1,12}$/);
const sceneName = fc.stringMatching(/^[a-z0-9]([a-z0-9 ]{0,22}[a-z0-9])?$/);

export interface EmbeddedOnly {
  id: string;
  patch: Patch;
}

/** The shared pieces one generated case is drawn from. */
interface Ctx {
  library: LibraryEntry[]; // Factory_Presets first, then the producer's own
  embedded: EmbeddedOnly[]; // a Patch only the Project holds (not in `library`); 0 or 1
  banks: PadBank[];
  guests: GuestEntry[]; // only the guests some Pad borrows from
}

// ---------- Pad_Banks ----------

const filledPad = fc.record({ slice: padSlice(), settings: padSettings(), label: word });

/** A bank of the usual shape, or one with exactly one filled Pad. */
function bankArb(id: string): fc.Arbitrary<PadBank> {
  const oneFilled = fc
    .tuple(filledPad, fc.integer({ min: 0, max: 15 }), word)
    .map(([pad, at, name]): PadBank => ({ id, name, pads: Array.from({ length: 16 }, (_, i) => (i === at ? pad : null)) }));
  const usual = fc
    .tuple(fc.array(fc.option(filledPad, { nil: null, freq: 3 }), { minLength: 16, maxLength: 16 }), word)
    .map(([pads, name]): PadBank => ({ id, name, pads }));
  return fc.oneof({ arbitrary: usual, weight: 2 }, { arbitrary: oneFilled, weight: 2 }).filter((b) => validatePadBank(b) !== null);
}

/** Moves some filled Pads onto a Guest_Entry's record and keeps only the guests that are used. */
function borrow(banks: readonly PadBank[], guests: readonly GuestEntry[], seed: number): { banks: PadBank[]; guests: GuestEntry[] } {
  if (guests.length === 0) return { banks: [...banks], guests: [] };
  const used = new Set<string>();
  const out = banks.map((b, bi) => ({
    ...b,
    pads: b.pads.map((pad, i) => {
      if (pad === null || (i + bi + seed) % 3 !== 0) return pad;
      const g = guests[(i + seed) % guests.length] as GuestEntry;
      used.add(g.id);
      return { ...pad, slice: { ...pad.slice, lane: g.stems[0] as string, record: g.id } };
    }),
  }));
  return { banks: out, guests: guests.filter((g) => used.has(g.id)) };
}

function ctxArb(): fc.Arbitrary<Ctx> {
  const banksArb = fc
    .integer({ min: 1, max: 2 })
    .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => bankArb(`b${i + 1}`))));
  const guestsArb = fc
    .integer({ min: 0, max: 2 })
    .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => guestEntry(GUEST_POOL[i] as string))));
  return fc
    .tuple(fc.array(patch(), { maxLength: 4 }), fc.array(patch(), { maxLength: 1 }), banksArb, guestsArb, fc.nat(5))
    .map(([own, only, banks, guests, seed]) => {
      const userEntries: LibraryEntry[] = own.map((p, i) => ({ id: `user-${i + 1}`, patch: p, factory: false }));
      const b = borrow(banks, guests, seed);
      return {
        library: libraryOf(userEntries),
        embedded: only.map((p) => ({ id: ORPHAN_ID, patch: p })),
        banks: b.banks,
        guests: b.guests,
      };
    });
}

// ---------- Scenes ----------

/** A note whose pitch lies in [lo, hi] and which fits a roll of `bars` bars. */
function noteIn(bars: number, lo: number, hi: number): fc.Arbitrary<RollNote> {
  return fc.integer({ min: 0, max: bars * 16 - 1 }).chain((step) =>
    fc.record({
      pitch: fc.integer({ min: lo, max: hi }),
      step: fc.constant(step),
      length: fc.integer({ min: 1, max: bars * 16 - step }),
      velocity: fc.integer({ min: 1, max: 127 }),
    }),
  );
}

/** A part with notes in the melody range, in the bass range, in neither (56..59, 85..108, 24..27), or none. */
function partArb(patchId: fc.Arbitrary<string>): fc.Arbitrary<SynthPart> {
  const kinds: ReadonlyArray<readonly [number, number] | null> = [
    [MELODY_RANGE.min, MELODY_RANGE.max],
    [BASS_RANGE.min, BASS_RANGE.max],
    [BASS_RANGE.max + 1, MELODY_RANGE.min - 1],
    [MELODY_RANGE.max + 1, 108],
    [24, BASS_RANGE.min - 1],
    null,
  ];
  return fc
    .tuple(fc.constantFrom(1, 2, 3, 4 as const), fc.constantFrom(...kinds))
    .chain(([bars, range]) =>
      fc.record(
        {
          patchId,
          volume: fc.integer({ min: 0, max: 100 }),
          mute: fc.boolean(),
          snapMode: fc.constantFrom("scale" as const, "chromatic" as const),
          bars: fc.constant(bars),
          notes: range === null ? fc.constant([] as RollNote[]) : fc.array(noteIn(bars, range[0], range[1]), { minLength: 1, maxLength: 6 }),
          followChords: fc.boolean(),
        },
        { requiredKeys: ["patchId", "volume", "mute", "snapMode", "bars", "notes"] },
      ),
    );
}

const patternArb = fc.oneof(
  fc.constant(DRUM_VOICES.map(() => Array.from({ length: STEPS }, () => false))),
  fc.array(fc.array(fc.boolean(), { minLength: STEPS, maxLength: STEPS }), {
    minLength: DRUM_VOICES.length,
    maxLength: DRUM_VOICES.length,
  }),
);

function sceneWith(patchId: fc.Arbitrary<string>, cell: fc.Arbitrary<PadRef | null>): fc.Arbitrary<Scene> {
  return fc
    .record({
      name: sceneName,
      lanes: fc.dictionary(
        fc.constantFrom("voice", "band", "instrument-piano"),
        fc.record({ mute: fc.boolean(), solo: fc.boolean(), locked: fc.boolean() }),
      ),
      phrase: fc.option(
        fc
          .tuple(fc.double({ min: 0, max: 100, ...finite }), fc.double({ min: 0.1, max: 50, ...finite }))
          .map(([start, len]) => ({ kind: "voice", start: start + 0, end: start + len })),
        { nil: null },
      ),
      pattern: patternArb,
      padSteps: fc.array(cell, { minLength: STEPS, maxLength: STEPS }),
      parts: fc.array(partArb(patchId), { maxLength: 4 }),
    })
    .filter((s) => validateScene(s) !== null);
}

function sceneFor(ctx: Ctx): fc.Arbitrary<Scene> {
  const ids = ctx.library.map((e) => e.id);
  const patchId =
    ctx.embedded.length > 0
      ? fc.oneof({ arbitrary: fc.constantFrom(...ids), weight: 9 }, { arbitrary: fc.constant(ORPHAN_ID), weight: 1 })
      : fc.constantFrom(...ids);
  const filled: PadRef[] = [];
  for (const b of ctx.banks) {
    b.pads.forEach((p, i) => {
      if (p !== null) filled.push({ bank: b.id, pad: i });
    });
  }
  const choices: { arbitrary: fc.Arbitrary<PadRef | null>; weight: number }[] = [
    { arbitrary: fc.constant(null), weight: 2 },
    { arbitrary: padRef(ctx.banks.map((b) => b.id)), weight: 1 },
  ];
  if (filled.length > 0) choices.push({ arbitrary: fc.constantFrom(...filled), weight: 3 });
  const cell = fc.oneof(...choices);
  return sceneWith(patchId, cell);
}

/** A Scene across every shape the Variation_Module meets (see the file header of the spec's design). */
export function fcScene(): fc.Arbitrary<Scene> {
  return ctxArb().chain(sceneFor);
}

// ---------- Record_Key ----------

export function fcRecordKey(): fc.Arbitrary<RecordKey | null> {
  return fc.option(recordKey(), { nil: null }) as fc.Arbitrary<RecordKey | null>;
}

// ---------- Variation_Input ----------

/** A Source_Scene, a Variation_Input for it, and the pieces a Project around them needs. */
export interface VariationCase {
  source: Scene;
  input: VariationInput;
  guests: GuestEntry[];
  /** Patches that only the Project holds (not in `input.library`). */
  embedded: EmbeddedOnly[];
}

/**
 * The library holds the current Patch of every part except the Project-only one, so Sound can usually
 * change a part. `input.library` is in a random order (Factory_Presets first, or the producer's first).
 */
export function fcVariationInput(): fc.Arbitrary<VariationCase> {
  return ctxArb().chain((ctx) =>
    fc
      .record({
        source: sceneFor(ctx),
        seed: fc.integer({ min: 0, max: 4294967295 }),
        aspects: fc.oneof(fc.constant([...ASPECTS]), fc.subarray([...ASPECTS])),
        strength: fc.constantFrom<Strength>("subtle", "clear", "bold"),
        key: fcRecordKey(),
        reversed: fc.boolean(),
      })
      .map(({ source, seed, aspects, strength, key, reversed }): VariationCase => {
        const input: VariationInput = {
          seed,
          aspects: new Set<Aspect>(aspects),
          strength,
          key,
          banks: ctx.banks,
          library: reversed ? [...ctx.library].reverse() : ctx.library,
        };
        return { source, input, guests: ctx.guests, embedded: ctx.embedded };
      }),
  );
}

// ---------- Songs and slots ----------

const BANK_IDS = ["b1"] as const;

/** A Song of 2 to 8 Sections in which a later Section repeats the Scene of an earlier one. */
function repeatingSong(pool: readonly number[]): fc.Arbitrary<Song> {
  const pick = fc.constantFrom(...pool);
  return fc
    .tuple(
      fc.array(pick, { minLength: 1, maxLength: 4 }),
      fc.array(fc.nat(100), { minLength: 1, maxLength: 4 }),
      fc.array(fc.integer({ min: 1, max: 16 }), { minLength: 8, maxLength: 8 }),
    )
    .map(([base, again, bars]) => {
      const indices = [...base, ...again.map((n) => base[n % base.length] as number)];
      return indices.map((sceneIndex, i) => ({ sceneIndex, bars: bars[i] as number }));
    });
}

/** A Song, sometimes holding Repeated_Sections (about half the cases). */
export function fcSong(): fc.Arbitrary<Song> {
  return fc.oneof(song(), repeatingSong([0, 1, 2, 3, 4, 5, 6, 7]));
}

/**
 * Eight Scene_Slots mixing null, a named empty Scene and an occupied Scene.
 * Occupied Scenes use the Factory_Presets and Pad_Refs into bank "b1" only, so a Project with any
 * generated `padBanks()` first bank, and the factory library, holds them validly.
 */
export function fcSlotLayout(): fc.Arbitrary<SceneSlot[]> {
  const occupied = sceneWith(fc.constantFrom(...FACTORY_IDS), fc.option(padRef(BANK_IDS), { nil: null, freq: 2 })).filter(
    (s) => !isEmptyScene(s),
  );
  const slot = (i: number): fc.Arbitrary<SceneSlot> =>
    fc.oneof(
      { arbitrary: fc.constant<SceneSlot>(null), weight: 1 },
      { arbitrary: fc.constant<SceneSlot>(emptyScene(SCENE_LETTERS[i] as string)), weight: 1 },
      { arbitrary: occupied, weight: 2 },
    );
  return fc.tuple(...SCENE_LETTERS.map((_, i) => slot(i))) as unknown as fc.Arbitrary<SceneSlot[]>;
}

/** A slot layout and a Song with at least one Repeated_Section, drawn from the occupied slots when there are any. */
export function fcSongWithRepeats(): fc.Arbitrary<{ slots: SceneSlot[]; song: Song }> {
  return fcSlotLayout().chain((slots) => {
    const occupied = slots.flatMap((s, i) => (s !== null && !isEmptyScene(s) ? [i] : []));
    return repeatingSong(occupied.length > 0 ? occupied : [0]).map((sg) => ({ slots, song: sg }));
  });
}

// ---------- A Project around generated parts ----------

/**
 * A version 5 Project holding `scenes` in slots 0..7 (null-padded). Embeds the producer's own
 * library Patches and the Project-only ones, and lists the guests the banks borrow from.
 */
export function projectAround(args: {
  recordId?: string;
  tempo?: number;
  scenes: readonly SceneSlot[];
  song: Song;
  banks: readonly PadBank[];
  guests?: readonly GuestEntry[];
  library?: readonly LibraryEntry[];
  embedded?: readonly EmbeddedOnly[];
  /** The Intro and the Ending; Default_Ends when omitted. Property tests pass a drawn `fcEnds()`. */
  ends?: Ends;
}): ProjectFile {
  const own = (args.library ?? []).filter((e) => !e.factory).map((e) => ({ id: e.id, patch: e.patch }));
  const slots = Array.from({ length: 8 }, (_, i) => args.scenes[i] ?? null);
  return {
    format: "gramophantom-project",
    schemaVersion: 5,
    recordId: args.recordId ?? "host-record",
    tempo: args.tempo ?? 100,
    banks: [...args.banks],
    scenes: slots,
    song: [...args.song],
    patches: [...own, ...(args.embedded ?? [])],
    guests: [...(args.guests ?? [])],
    mix: DEFAULT_MIX,
    intro: (args.ends ?? DEFAULT_ENDS).intro,
    ending: (args.ends ?? DEFAULT_ENDS).ending,
  };
}

/** Any Intro and any Ending, for a Project built by `projectAround`. */
export const fcEnds = (): fc.Arbitrary<Ends> => ends();
