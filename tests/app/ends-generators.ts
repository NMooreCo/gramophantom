// Shared fast-check generators for song-endings (spec: song-endings, task 1.2).
// Built on tests/app/generators.ts. Valid values only, except `damagedEnds`, which is always refused by `validateEnds`.
// No generator here holds a slur or offensive string.
import fc from "fast-check";
import type { Chord } from "../../src/app/audio/chords.js";
import { CHORDS } from "../../src/app/audio/chords.js";
import type { RecordKey } from "../../src/app/audio/recordKey.js";
import type { SynthPart } from "../../src/app/audio/rollNotes.js";
import type { Ending, Ends, Intro } from "../../src/app/audio/songEnds.js";
import type { Section, Song } from "../../src/app/audio/songTimeline.js";
import { ending, intro } from "./ends-arbitraries.js";
import { recordKey, synthPart } from "./generators.js";

// ---------- Songs, tempos, keys, parts ----------

/** A Song with 1 to 8 Sections of 1 to 16 Bars, scene indexes 0..7, Chords on some Sections (one per Bar). */
export const endsSong = (): fc.Arbitrary<Song> =>
  fc.array(
    fc
      .record({
        sceneIndex: fc.integer({ min: 0, max: 7 }),
        bars: fc.integer({ min: 1, max: 16 }),
        withChords: fc.boolean(),
        seed: fc.array(fc.constantFrom(...CHORDS), { minLength: 16, maxLength: 16 }),
      })
      .map(({ sceneIndex, bars, withChords, seed }): Section => {
        const chords: readonly Chord[] = seed.slice(0, bars);
        return withChords ? { sceneIndex, bars, chords } : { sceneIndex, bars };
      }),
    { minLength: 1, maxLength: 8 },
  );

/** A Song of exactly one Section, one Bar long: the span-clamp case. */
export const oneBarSong = (): fc.Arbitrary<Song> => fc.constant([{ sceneIndex: 0, bars: 1 }] as Song);

/** Session tempo in whole BPM, 60 to 180. */
export const endsTempo = (): fc.Arbitrary<number> => fc.integer({ min: 60, max: 180 });

/** A record key, or null (no key, so C major). */
export const endsKey = (): fc.Arbitrary<RecordKey | null> => fc.option(recordKey(), { nil: null, freq: 4 });

/** A Melody_Part with at least one note, plus its index in a Scene (0..3), or null for "no Melody_Part". */
export const melodyArg = (): fc.Arbitrary<{ part: SynthPart; partIndex: number } | null> =>
  fc.option(
    fc
      .record({
        part: synthPart().filter((p) => p.notes.length > 0),
        partIndex: fc.integer({ min: 0, max: 3 }),
      })
      .map(({ part, partIndex }) => ({ part: { ...part, mute: false }, partIndex })),
    { nil: null, freq: 4 },
  );

/** The Synth_Parts of the last Scene: 0 to 4 parts. */
export const lastParts = (): fc.Arbitrary<readonly SynthPart[]> => fc.array(synthPart(), { maxLength: 4 });

// The Intro, Ending and Ends arbitraries live in ends-arbitraries.ts (so generators.ts can use them without a cycle).
export { intro, introNone, introCountIn, introPickup, introFadeIn, ending, endingNone, endingCold, endingHold, endingRitardando, endingHoldRitardando, endingFade, ends } from "./ends-arbitraries.js";


// ---------- Damaged values (for P127): every one is refused by validateEnds ----------

/** Values that are never an integer inside a small range such as 1..8. */
const badNumber = fc.constantFrom<unknown>(-1, 0, 9, 100, 1.5, 2.5, Number.NaN, Number.POSITIVE_INFINITY, "2", null, undefined, true, [], {});

/** Values that are never an integer inside 50..95. */
const badPercent = fc.constantFrom<unknown>(0, 49, 96, 100, 80.5, Number.NaN, Number.NEGATIVE_INFINITY, "80", null, undefined, false);

const badKind = fc.constantFrom<unknown>("loop", "", "Hold", "fade-out", 7, null, undefined, [], {});

const notARecord = fc.constantFrom<unknown>(null, undefined, 0, 1, "none", "", true, []);

/** An Intro value that `validateIntro` refuses. */
export const damagedIntro = (): fc.Arbitrary<unknown> =>
  fc.oneof(
    notARecord,
    badKind.map((kind) => ({ kind })),
    badNumber.filter((v) => !(v === 1 || v === 2)).map((bars) => ({ kind: "count-in", bars, sound: "sticks" })),
    fc.constantFrom<unknown>("drums", "", 3, null, undefined).map((sound) => ({ kind: "count-in", bars: 1, sound })),
    badNumber.filter((v) => !(v === 1 || v === 2 || v === 3)).map((beats) => ({ kind: "pickup", beats })),
    badNumber.filter((v) => !(v === 1 || v === 2 || v === 3 || v === 4)).map((bars) => ({ kind: "fade-in", bars })),
    fc.constant({ kind: "count-in" }),
    fc.constant({ kind: "pickup" }),
    fc.constant({ kind: "fade-in" }),
  );

/** An Ending value that `validateEnding` refuses. */
export const damagedEnding = (): fc.Arbitrary<unknown> => {
  const not1to4 = badNumber.filter((v) => !(v === 1 || v === 2 || v === 3 || v === 4));
  return fc.oneof(
    notARecord,
    badKind.map((kind) => ({ kind })),
    not1to4.map((beats) => ({ kind: "hold", beats, end: "cymbal" })),
    fc.constantFrom<unknown>("gong", "", 1, null, undefined).map((end) => ({ kind: "hold", beats: 2, end })),
    not1to4.map((bars) => ({ kind: "ritardando", bars, endPercent: 80 })),
    badPercent.map((p) => ({ kind: "ritardando", bars: 2, endPercent: p })),
    not1to4.map((beats) => ({ kind: "hold-ritardando", beats, end: "roll", bars: 2, endPercent: 80 })),
    badPercent.map((p) => ({ kind: "hold-ritardando", beats: 2, end: "cymbal", bars: 2, endPercent: p })),
    badNumber.filter((v) => !(typeof v === "number" && Number.isInteger(v) && v >= 2 && v <= 8)).map((bars) => ({ kind: "fade", bars })),
    fc.constant({ kind: "hold" }),
    fc.constant({ kind: "ritardando" }),
    fc.constant({ kind: "fade" }),
  );
};

/**
 * A value `validateEnds` refuses: not a record, a missing field, or a valid half with a damaged half. Never an
 * object that merely carries extra keys, since those are cleaned, not refused.
 */
export const damagedEnds = (): fc.Arbitrary<unknown> =>
  fc.oneof(
    notARecord,
    intro().map((i) => ({ intro: i })),
    ending().map((e) => ({ ending: e })),
    fc.record({ intro: damagedIntro(), ending: ending() }),
    fc.record({ intro: intro(), ending: damagedEnding() }),
    fc.record({ intro: damagedIntro(), ending: damagedEnding() }),
  );
