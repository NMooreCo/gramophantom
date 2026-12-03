// Shared fast-check generators for the record-shop property tests (spec: record-shop, task 1.1).
// No generator here holds a slur or offensive string.
import fc from "fast-check";

export const stemTempo = fc.double({ min: 40, max: 240, noNaN: true, noDefaultInfinity: true });
export const sessionTempo = fc.integer({ min: 60, max: 180 });
export const bars = fc.integer({ min: 1, max: 64 });

// Ratio exactly sqrt(2) or 1/sqrt(2) times a power of two (up to floating-point error), plus
// exact ratios 1, 2 and 1/2, to exercise the Fold tie-break. Kept inside 40..240.
export const boundaryPair = fc
  .oneof(
    fc
      .tuple(sessionTempo, fc.constantFrom(Math.SQRT2, Math.SQRT1_2), fc.integer({ min: -3, max: 3 }))
      .map(([s, half, j]) => ({ stem: s * 2 ** j * half, session: s })),
    fc.tuple(sessionTempo, fc.constantFrom(1, 2, 0.5)).map(([s, r]) => ({ stem: s * r, session: s })),
  )
  .filter(({ stem }) => stem >= 40 && stem <= 240);

// Start >= 0, end later by >= 80 ms, end <= 600 s, non-integers included.
export const phrase = fc.double({ min: 0, max: 599.92, noNaN: true, noDefaultInfinity: true }).chain((start) =>
  fc
    .double({ min: Math.min(600, start + 0.08), max: 600, noNaN: true, noDefaultInfinity: true })
    .map((end) => ({ start, end })),
);

// Export name parts
const RESERVED = [..."<>:\"/\\|?*"];
const reserved = fc.array(fc.constantFrom(...RESERVED), { minLength: 1, maxLength: 50 }).map((a) => a.join(""));
const controls = fc
  .array(
    fc.integer({ min: 0, max: 0x1f }).map((n) => String.fromCharCode(n)),
    { minLength: 1, maxLength: 20 },
  )
  .map((a) => a.join(""));
const DEVICES = ["CON", "PRN", "AUX", "NUL", ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n) => [`COM${n}`, `LPT${n}`])];
const device = fc
  .tuple(
    fc.constantFrom(...DEVICES),
    fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }),
    fc.constantFrom("", ".", " ", ". ", ".txt", ".wav ", " .x"),
  )
  .map(([d, flips, tail]) => [...d].map((c, i) => (flips[i % 5] ? c.toLowerCase() : c.toUpperCase())).join("") + tail);
const lone = fc.constantFrom("\ud800", "\udc00", "a\ud83d", "\ude00b");
const blank = fc.constantFrom("", " ", "   ", "\t\n", ".", "...", ". .", " . ");
const long = fc.oneof(
  fc.string({ minLength: 200, maxLength: 1000 }),
  fc.constant("あ".repeat(500)),
  fc.constant("😀".repeat(400)),
);
export const namePart = fc.oneof(
  fc.string({ unit: "grapheme", maxLength: 100 }),
  fc.string({ unit: "binary", maxLength: 1000 }),
  fc.string({ unit: "grapheme-composite", maxLength: 60 }), // emoji, combining marks
  fc.constant("שלום עולם\u202Eexe"), // right-to-left text and an override
  reserved,
  controls,
  device,
  lone,
  blank,
  long,
);
export const yearPart = fc.oneof(fc.integer({ min: 1800, max: 2100 }), fc.integer(), fc.double(), namePart);
export const kindPart = fc.oneof(
  fc.constantFrom("voice", "band"),
  namePart.map((n) => `instrument-${n}`),
  namePart,
);
export const nameParts = fc.record({ artist: namePart, title: namePart, year: yearPart, kind: kindPart });
export const extension = fc.constantFrom(".wav", ".txt");

// Catalog_API answers for the export offer
const stem = fc.record({
  kind: kindPart,
  format: fc.constantFrom("wav", "mp3"),
  bytes: fc.nat(),
  url: fc.constant("/audio/x/voice?format=wav"),
});
const stems = fc.array(stem, { maxLength: 6 });
const wavVoiceAndBand = fc.constant([
  { kind: "voice", format: "wav", bytes: 1, url: "/audio/x/voice?format=wav" },
  { kind: "band", format: "wav", bytes: 1, url: "/audio/x/band?format=wav" },
]);
const maybeStems = fc.oneof(fc.constant(undefined), stems, wavVoiceAndBand);
export const clearedAnswer = fc.record({
  kind: fc.constant("record" as const),
  record: fc.record({ status: fc.constant("cleared"), stems: maybeStems }, { requiredKeys: ["status"] }),
});
export const arrivingAnswer = fc.record({
  kind: fc.constant("record" as const),
  record: fc.record(
    { status: fc.constantFrom("arriving", "locked", "hidden", ""), stems: maybeStems },
    { requiredKeys: ["status"] },
  ),
});
export const refusedAnswer = fc.constant({ kind: "refused" as const });
export const lockedAnswer = fc.oneof(arrivingAnswer, refusedAnswer);
export const selection = fc.array(kindPart, { maxLength: 8 });

// ---------------------------------------------------------------------------
// shop-redesign (task 4.1). Types are local so no generator imports a module that
// may not exist yet. Existing generators above are unchanged.
// ---------------------------------------------------------------------------

const finite = { noNaN: true, noDefaultInfinity: true } as const;
const round3 = (n: number): number => Math.round(n * 1000) / 1000;

export interface GenTempoMap {
  medianBpm: number;
  beats: number[];
}

// 0 to 200 strictly increasing beats, spacing 0.2 to 1.5 s, with or without a marker at 0.
export const beatTimes = fc
  .tuple(
    fc.boolean(),
    fc.double({ min: 0.2, max: 5, ...finite }),
    fc.array(fc.double({ min: 0.2, max: 1.5, ...finite }), { minLength: 0, maxLength: 200 }),
  )
  .map(([startsAtZero, first, gaps]) => {
    if (gaps.length === 0) return [] as number[];
    const out: number[] = [];
    let t = startsAtZero ? 0 : first;
    out.push(t);
    for (const g of gaps.slice(0, 199)) {
      t += g;
      out.push(t);
    }
    return out.slice(0, 200);
  });
export const tempoMap: fc.Arbitrary<GenTempoMap> = fc.record({
  medianBpm: fc.double({ min: 40, max: 240, ...finite }),
  beats: beatTimes,
});

export interface GenLoopPoint {
  startSec: number;
  endSec: number;
}

// Track duration 0.1 to 600 s, non-integers included.
export const trackDuration = fc.oneof(
  fc.double({ min: 0.1, max: 600, ...finite }),
  fc.integer({ min: 1, max: 600 }),
);

// Duration that can be shorter than the last marker: a map plus a duration drawn
// either well past the markers or anywhere in 0.1..600.
export const mapAndDuration = fc
  .tuple(beatTimes, trackDuration, fc.boolean())
  .map(([beats, dur, cutShort]) => {
    const last = beats[beats.length - 1] ?? 0;
    const duration = cutShort && last > 0.1 ? Math.max(0.1, last * 0.5) : dur;
    return { beats, duration };
  });

// 0 to 16 loop-point pairs: on the markers, off the markers, and past the duration.
export const loopPointsFor = (beats: readonly number[], duration: number): fc.Arbitrary<GenLoopPoint[]> => {
  const anyTime = fc.double({ min: 0, max: duration * 1.5 + 1, ...finite });
  const time = beats.length
    ? fc.oneof(fc.constantFrom(...beats), anyTime, fc.double({ min: duration, max: duration + 100, ...finite }))
    : anyTime;
  return fc
    .array(fc.tuple(time, fc.double({ min: 0.001, max: 20, ...finite })), { minLength: 0, maxLength: 16 })
    .map((pairs) => pairs.map(([s, len]) => ({ startSec: s, endSec: round3(s + len) + 0.001 })));
};
export const loopPoints = fc
  .tuple(beatTimes, trackDuration)
  .chain(([beats, duration]) => loopPointsFor(beats, duration));

// Everything the phrase preselection reads.
export const marksAndDuration = fc
  .tuple(mapAndDuration, fc.boolean())
  .chain(([{ beats, duration }, hasLoops]) =>
    (hasLoops ? loopPointsFor(beats, duration) : fc.constant([] as GenLoopPoint[])).map((lps) => ({
      marks: { beats, loopPoints: lps } as { beats: number[]; loopPoints: GenLoopPoint[] },
      duration,
    })),
  );

// Drag: pointer times from below 0 to above the duration, either direction.
export const dragFor = (duration: number) =>
  fc.record({
    fromTime: fc.double({ min: -5, max: duration + 5, ...finite }),
    toTime: fc.double({ min: -5, max: duration + 5, ...finite }),
  });
export const drag = trackDuration.chain((duration) =>
  dragFor(duration).map((d) => ({ ...d, duration })),
);

// Stem list with withheld (kinds only), as the record detail carries it.
const stemKind = fc.constantFrom(
  "voice",
  "band",
  "instrument-cornet",
  "instrument-tuba",
  "instrument-banjo",
  "instrument-piano",
  "instrument-clarinet",
);
export interface GenStemEntry {
  kind: string;
  format: "wav" | "mp3";
  bytes: number;
  url: string;
  tempoBpm?: number;
}
export const publishedStems: fc.Arbitrary<GenStemEntry[]> = fc.array(
  fc.record(
    {
      kind: stemKind,
      format: fc.constantFrom("wav" as const, "mp3" as const),
      bytes: fc.integer({ min: 1, max: 50_000_000 }),
      url: fc.constant("/audio/x/voice?format=wav"),
      tempoBpm: fc.double({ min: 40, max: 240, ...finite }),
    },
    { requiredKeys: ["kind", "format", "bytes", "url"] },
  ),
  { maxLength: 8 },
);
// Withheld kinds may overlap the published ones; order and duplicates are free.
export const withheldKinds: fc.Arbitrary<{ kind: string }[]> = fc.array(
  stemKind.map((kind) => ({ kind })),
  { maxLength: 6 },
);
export const stemListWithWithheld = fc.record({
  id: fc.constant("rec-1"),
  stems: publishedStems,
  withheld: fc.option(withheldKinds, { nil: undefined }),
});

// Transport position 0 to 3600 s with a session tempo 60 to 180.
export const transportPosition = fc.double({ min: 0, max: 3600, ...finite });
export const positionAndTempo = fc.record({ position: transportPosition, tempo: sessionTempo });

// Chip records: published kinds, or undefined while unknown.
export const CHIP_CRATES = ["blues", "jazz", "dance", "vocal", "novelty"] as const;
export interface GenChipRecord {
  id: string;
  crate: string;
  kinds: readonly string[] | undefined;
}
export const chipRecord: fc.Arbitrary<GenChipRecord> = fc.record({
  id: fc.stringMatching(/^[a-z0-9-]{1,24}$/),
  crate: fc.constantFrom(...CHIP_CRATES),
  kinds: fc.option(
    fc.array(fc.oneof(stemKind, fc.constantFrom("", "original", "other")), { maxLength: 6 }),
    { nil: undefined },
  ),
});
export const chipRecords = fc.array(chipRecord, { maxLength: 40 });
export const chipState = fc.record({
  crate: fc.option(fc.constantFrom(...CHIP_CRATES), { nil: null }),
  stems: fc.uniqueArray(fc.constantFrom("voice" as const, "band" as const, "instrumental" as const), {
    maxLength: 3,
  }),
});

// ---------------------------------------------------------------------------
// song-builder (task 1.5). Only valid values: tonic 0..11, either mode, whole cents -50..50.
// ---------------------------------------------------------------------------
export interface GenRecordKey {
  tonic: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;
  mode: "major" | "minor";
  cents: number;
}
export const recordKey = (): fc.Arbitrary<GenRecordKey> =>
  fc.record({
    tonic: fc.constantFrom(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11 as const),
    mode: fc.constantFrom("major" as const, "minor" as const),
    cents: fc.integer({ min: -50, max: 50 }),
  });

// ---------------------------------------------------------------------------
// song-builder (task 2.13). Only valid values, kept small for speed.
// ---------------------------------------------------------------------------
import { FACTORY_PRESETS } from "../../src/app/audio/factoryPresets.js";
import { DRUM_VOICES, STEPS as GRID_STEPS } from "../../src/app/audio/grid.js";
import { RANGES } from "../../src/app/audio/synthParams/ranges.js";
import { ENGINE_KINDS } from "../../src/app/audio/synthParams/types.js";
import type { EngineKind } from "../../src/app/audio/synthParams/types.js";
import type { Patch } from "../../src/app/audio/patchSchema.js";
import type { RollNote, SynthPart } from "../../src/app/audio/rollNotes.js";
import type { Scene } from "../../src/app/audio/sceneModel.js";
import type { SectionOverrides, Song } from "../../src/app/audio/songTimeline.js";
import { DEFAULT_MIX } from "../../src/app/audio/deskModel.js";
import { ending, intro } from "./ends-arbitraries.js";
import type { ProjectFile, ProjectFileV1 } from "../../src/app/audio/projectSchema.js";
import type { PadBank, PadSettings, PadSlice } from "../../src/app/audio/padBank.js";
import type { PadRef } from "../../src/app/audio/padStepRow.js";
import type { SceneV1 } from "../../src/app/audio/sceneModel.js";

const FACTORY_IDS: readonly string[] = FACTORY_PRESETS.map((f) => f.id);
const sbFinite = { noNaN: true, noDefaultInfinity: true } as const;
const sbName = (max: number) => fc.stringMatching(new RegExp(`^[a-z0-9]([a-z0-9 ]{0,${max - 2}}[a-z0-9])?$`));

/** A note that fits a roll of `bars` bars. */
export const rollNote = (bars: number = 4): fc.Arbitrary<RollNote> =>
  fc.integer({ min: 0, max: bars * 16 - 1 }).chain((step) =>
    fc.record({
      pitch: fc.integer({ min: 24, max: 108 }),
      step: fc.constant(step),
      length: fc.integer({ min: 1, max: bars * 16 - step }),
      velocity: fc.integer({ min: 1, max: 127 }),
    }),
  );

export const synthPart = (patchIds: readonly string[] = FACTORY_IDS): fc.Arbitrary<SynthPart> =>
  fc.constantFrom(1, 2, 3, 4 as const).chain((b) =>
    fc.record({
      patchId: fc.constantFrom(...patchIds),
      volume: fc.integer({ min: 0, max: 100 }),
      mute: fc.boolean(),
      snapMode: fc.constantFrom("scale" as const, "chromatic" as const),
      bars: fc.constant(b),
      notes: fc.array(rollNote(b), { maxLength: 6 }),
    }),
  );

/** A schema version 1 Scene: cells hold pad numbers 1..8 (song-builder). */
export const sceneV1 = (patchIds: readonly string[] = FACTORY_IDS): fc.Arbitrary<SceneV1> =>
  fc.record({
    name: sbName(24),
    lanes: fc.dictionary(
      fc.constantFrom("voice", "band", "instrument-piano"),
      fc.record({ mute: fc.boolean(), solo: fc.boolean(), locked: fc.boolean() }),
    ),
    phrase: fc.option(
      fc
        .tuple(fc.double({ min: 0, max: 100, ...sbFinite }), fc.double({ min: 0.1, max: 50, ...sbFinite }))
        .map(([start, len]) => ({ kind: "voice", start: start + 0, end: start + len })),
      { nil: null },
    ),
    pattern: fc.array(fc.array(fc.boolean(), { minLength: GRID_STEPS, maxLength: GRID_STEPS }), {
      minLength: DRUM_VOICES.length,
      maxLength: DRUM_VOICES.length,
    }),
    padSteps: fc.array(fc.option(fc.integer({ min: 1, max: 8 }), { nil: null }), {
      minLength: 16,
      maxLength: 16,
    }),
    parts: fc.array(synthPart(patchIds), { maxLength: 4 }),
  });

/** A Pad_Ref into one of `bankIds`. */
export const padRef = (bankIds: readonly string[] = ["b1"]): fc.Arbitrary<PadRef> =>
  // One integer per cell keeps this as cheap as the old pad-number cells (many slow tests generate 128 cells).
  fc.integer({ min: 0, max: bankIds.length * 16 - 1 }).map((n) => ({ bank: bankIds[n >> 4] as string, pad: n & 15 }));

/** A version 2 Scene: the same shape as sceneV1, with cells holding Pad_Refs into `bankIds`. */
export const scene = (patchIds: readonly string[] = FACTORY_IDS, bankIds: readonly string[] = ["b1"]): fc.Arbitrary<Scene> =>
  fc.record({
    name: sbName(24),
    lanes: fc.dictionary(
      fc.constantFrom("voice", "band", "instrument-piano"),
      fc.record({ mute: fc.boolean(), solo: fc.boolean(), locked: fc.boolean() }),
    ),
    phrase: fc.option(
      fc
        .tuple(fc.double({ min: 0, max: 100, ...sbFinite }), fc.double({ min: 0.1, max: 50, ...sbFinite }))
        .map(([start, len]) => ({ kind: "voice", start: start + 0, end: start + len })),
      { nil: null },
    ),
    pattern: fc.array(fc.array(fc.boolean(), { minLength: GRID_STEPS, maxLength: GRID_STEPS }), {
      minLength: DRUM_VOICES.length,
      maxLength: DRUM_VOICES.length,
    }),
    // Half the cells empty: bank pads schedule without a phrase, so this keeps the event count of the
    // song-builder generator (where only Scenes with a phrase scheduled pads).
    padSteps: fc.array(fc.option(padRef(bankIds), { nil: null, freq: 2 }), { minLength: 16, maxLength: 16 }),
    parts: fc.array(synthPart(patchIds), { maxLength: 4 }),
  });

export const padSettings = (): fc.Arbitrary<PadSettings> =>
  fc.record({
    pitch: fc.integer({ min: -24, max: 24 }),
    // Scaled integers: cheap to generate and shrink, and still hit both range ends and fractions.
    gainDb: fc.integer({ min: -3600, max: 600 }).map((v) => v / 100),
    attackMs: fc.integer({ min: 300, max: 200000 }).map((v) => v / 100),
    releaseMs: fc.integer({ min: 1000, max: 400000 }).map((v) => v / 100),
    cutoffHz: fc.integer({ min: 1000, max: 180000 }).map((v) => v / 10),
    warblePct: fc.integer({ min: 0, max: 10000 }).map((v) => v / 100),
    mode: fc.constantFrom("one-shot" as const, "hold" as const, "loop" as const),
    reverse: fc.boolean(),
    choke: fc.constantFrom(null, 1 as const, 2 as const, 3 as const, 4 as const),
  });

export const padSlice = (): fc.Arbitrary<PadSlice> =>
  fc
    .tuple(
      fc.constantFrom("voice", "band", "original", "instrument-cornet"),
      fc.double({ min: 0, max: 3000, ...sbFinite }),
      fc.double({ min: 0.01, max: 50, ...sbFinite }),
    )
    .map(([lane, start, len]) => ({ lane, start: start + 0, end: Math.min(3600, start + len) }))
    .filter((s) => s.end - s.start >= 0.01);

/** A valid Pad_Bank with id `id`. */
export const padBank = (id: string = "b1"): fc.Arbitrary<PadBank> =>
  fc.record({
    id: fc.constant(id),
    name: sbName(24),
    pads: fc.array(
      fc.option(fc.record({ slice: padSlice(), settings: padSettings(), label: sbName(24) }), { nil: null, freq: 4 }),
      { minLength: 16, maxLength: 16 },
    ),
  });

/** 1 or 2 valid banks with ids b1, b2 (kept small: projectFile() runs in many slow round-trip tests). */
export const padBanks = (): fc.Arbitrary<PadBank[]> =>
  fc.integer({ min: 1, max: 2 }).chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => padBank(`b${i + 1}`))));

const sbParam = (r: { min: number; max: number; integer?: boolean }): fc.Arbitrary<number> =>
  r.integer === true
    ? fc.integer({ min: r.min, max: r.max })
    : fc.double({ min: r.min, max: r.max, ...sbFinite }).map((v) => v + 0);

export const patch = (engine?: EngineKind): fc.Arbitrary<Patch> =>
  (engine === undefined ? fc.constantFrom(...ENGINE_KINDS) : fc.constant(engine)).chain((kind) => {
    const shape: Record<string, fc.Arbitrary<number>> = {};
    for (const [key, r] of Object.entries(RANGES[kind])) shape[key] = sbParam(r);
    return fc.record({ params: fc.record(shape), name: sbName(32) }).map(({ params, name }) => {
      if (kind === "sampler") {
        // Keep endSec - startSec >= 0.01 (start 0..1000, gap 0.5..100).
        const start = Math.min(params["startSec"] as number, 1000);
        params["startSec"] = start;
        params["endSec"] = start + 0.5 + Math.min(Math.abs(params["endSec"] as number), 99.5);
      }
      return { name, engine: kind, params, schemaVersion: 1 as const };
    });
  });

/**
 * Normalised Section overrides only: at least one field set, `mutedParts` unique, sorted and
 * non-empty, `fill` an integer 0..4294967295. Matches what projectSchema and setSectionOverrides keep.
 */
export const overrides = (): fc.Arbitrary<SectionOverrides> =>
  fc
    .record(
      {
        drumsOff: fc.constant(true as const),
        mutedParts: fc
          .uniqueArray(fc.integer({ min: 0, max: 3 }), { minLength: 1, maxLength: 4 })
          .map((a) => [...a].sort((x, y) => x - y)),
        fill: fc.integer({ min: 0, max: 4294967295 }),
      },
      { requiredKeys: [] },
    )
    .filter((o) => Object.keys(o).length > 0);

// Keys with no overrides are left out, not set to undefined, so a JSON round trip is exact.
// 8 Sections of up to 32 Bars stay inside 64 Sections and 256 Bars.
export const song = (): fc.Arbitrary<Song> =>
  fc.array(
    fc.record(
      {
        sceneIndex: fc.integer({ min: 0, max: 7 }),
        bars: fc.integer({ min: 1, max: 32 }),
        overrides: overrides(),
      },
      { requiredKeys: ["sceneIndex", "bars"] },
    ),
    { maxLength: 8 },
  );

/** A schema version 1 Project (song-builder). */
export const projectFileV1 = (): fc.Arbitrary<ProjectFileV1> =>
  fc.array(patch(), { maxLength: 2 }).chain((patches) => {
    const embedded = patches.map((p, i) => ({ id: `embedded-${i}`, patch: p }));
    const ids = [...FACTORY_IDS, ...embedded.map((e) => e.id)];
    return fc.record({
      format: fc.constant("gramophantom-project" as const),
      schemaVersion: fc.constant(1 as const),
      recordId: fc.stringMatching(/^[a-z0-9-]{1,24}$/),
      tempo: sessionTempo,
      scenes: fc.array(fc.option(sceneV1(ids), { nil: null }), { minLength: 8, maxLength: 8 }),
      song: song(),
      patches: fc.constant(embedded),
    });
  });

/** A version 5 Project (no guests, Default_Mix, any Intro and Ending): banks, Pad_Ref cells into them, and the song-builder fields. */
export const projectFile = (): fc.Arbitrary<ProjectFile> =>
  fc.tuple(fc.array(patch(), { maxLength: 2 }), padBanks()).chain(([patches, banks]) => {
    const embedded = patches.map((p, i) => ({ id: `embedded-${i}`, patch: p }));
    const ids = [...FACTORY_IDS, ...embedded.map((e) => e.id)];
    const bankIds = banks.map((b) => b.id);
    return fc.record({
      format: fc.constant("gramophantom-project" as const),
      schemaVersion: fc.constant(5 as const),
      recordId: fc.stringMatching(/^[a-z0-9-]{1,24}$/),
      tempo: sessionTempo,
      banks: fc.constant(banks),
      scenes: fc.array(fc.option(scene(ids, bankIds), { nil: null }), { minLength: 8, maxLength: 8 }),
      song: song(),
      patches: fc.constant(embedded),
      guests: fc.constant([] as never[]),
      mix: fc.constant(DEFAULT_MIX),
      intro: intro(),
      ending: ending(),
    });
  });

// ---------------------------------------------------------------------------
// song-builder (task 21.3): the input of `buildStarter`.
// Key or none, tempo 60..180, phrase or none, any subset of stems with some greyed.
// One branch in four lists every stem greyed, so the "original greyed, no live stem" case is hit often.
// ---------------------------------------------------------------------------
import type { StarterInput } from "../../src/app/audio/starter.js";

const STARTER_KINDS = ["voice", "band", "original", "instrument-piano", "instrument-cornet", "instrument-tuba"] as const;

export const starterInput = (): fc.Arbitrary<StarterInput> => {
  const stemList = fc.oneof(
    { arbitrary: fc.uniqueArray(fc.record({ kind: fc.constantFrom(...STARTER_KINDS), greyed: fc.boolean() }), {
      selector: (s) => s.kind,
      maxLength: STARTER_KINDS.length,
    }), weight: 3 },
    { arbitrary: fc.uniqueArray(fc.constantFrom(...STARTER_KINDS), { maxLength: STARTER_KINDS.length }).map((kinds) =>
      kinds.map((kind) => ({ kind: kind as string, greyed: true })),
    ), weight: 1 },
  );
  return fc.record({
    recordKey: fc.option(recordKey(), { nil: null }),
    tempo: sessionTempo,
    phrase: fc.option(phrase, { nil: null }),
    stems: stemList,
  });
};

// song-shelf (task 4.3): `starterInput` plus the optional crate key and measured Lanes.
// The original `starterInput` is kept as it is, so the tests that use it keep their inputs.
const STARTER_STYLES = ["blues", "hot-jazz", "dance-band", "old-time", "stage-and-parlor", "unknown-crate"] as const;

// better-songs (task 3.1): a realistic Beat_Map and a Loudness_Profile with a quiet run and a loud run.
// A small seeded generator (mulberry32) keeps the arrays cheap to shrink: the seed is what shrinks.
const seededUnit = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/**
 * A strictly increasing Beat_Map in seconds: a start offset, a tempo of 50 to 200 BPM and per-interval
 * jitter of up to 8 percent (so every interval stays positive). Length is `minBeats` to `maxBeats`.
 */
export const beatMap = (
  opts: { minBeats?: number; maxBeats?: number } = {},
): fc.Arbitrary<number[]> =>
  fc
    .record({
      count: fc.integer({ min: opts.minBeats ?? 33, max: opts.maxBeats ?? 2000 }),
      bpm: fc.double({ min: 50, max: 200, noNaN: true, noDefaultInfinity: true }),
      jitter: fc.double({ min: 0, max: 0.08, noNaN: true, noDefaultInfinity: true }),
      start: fc.double({ min: 0, max: 2, noNaN: true, noDefaultInfinity: true }),
      seed: fc.integer({ min: 0, max: 0xffffffff }),
    })
    .map(({ count, bpm, jitter, start, seed }) => {
      const next = seededUnit(seed);
      const period = 60 / bpm;
      const beats: number[] = [start];
      for (let i = 1; i < count; i++) {
        const prev = beats[i - 1] as number;
        beats.push(prev + period * (1 + (next() * 2 - 1) * jitter));
      }
      return beats;
    });

export interface LoudnessCase {
  /** Mean-square energy per beat interval; length is beatCount - 1. */
  energies: number[];
  /** Beat-interval index ranges [start, end) of the injected runs. They do not overlap; quiet comes first. */
  quietRun: { start: number; end: number };
  loudRun: { start: number; end: number };
}

/**
 * Beat energies for a record of `beatCount` beats (33 to 2000): a mid-level body, a quiet run
 * (at least one Bar of four beats) and later a loud run (at least one Bar).
 */
export const loudnessProfile = (
  opts: { minBeats?: number; maxBeats?: number } = {},
): fc.Arbitrary<LoudnessCase> =>
  fc
    .record({
      beatCount: fc.integer({ min: opts.minBeats ?? 33, max: opts.maxBeats ?? 2000 }),
      quietLen: fc.integer({ min: 4, max: 16 }),
      loudLen: fc.integer({ min: 4, max: 16 }),
      quietAt: fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
      loudAt: fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
      body: fc.double({ min: 0.01, max: 0.05, noNaN: true, noDefaultInfinity: true }),
      quiet: fc.double({ min: 0, max: 0.0005, noNaN: true, noDefaultInfinity: true }),
      loud: fc.double({ min: 0.2, max: 0.6, noNaN: true, noDefaultInfinity: true }),
      seed: fc.integer({ min: 0, max: 0xffffffff }),
    })
    .map(({ beatCount, quietLen, loudLen, quietAt, loudAt, body, quiet, loud, seed }) => {
      const n = beatCount - 1; // at least 32 intervals: room for two runs of up to 16
      const next = seededUnit(seed);
      // Split the free space so the quiet run lies before the loud run.
      const free = n - quietLen - loudLen;
      const gapBefore = Math.floor(quietAt * (free + 1) * 0.999999);
      const gapBetween = Math.floor(loudAt * (free - gapBefore + 1) * 0.999999);
      const quietRun = { start: gapBefore, end: gapBefore + quietLen };
      const loudRun = { start: quietRun.end + gapBetween, end: quietRun.end + gapBetween + loudLen };
      const energies: number[] = [];
      for (let i = 0; i < n; i++) {
        const wobble = 0.8 + next() * 0.4;
        if (i >= quietRun.start && i < quietRun.end) energies.push(quiet * wobble);
        else if (i >= loudRun.start && i < loudRun.end) energies.push(loud * wobble);
        else energies.push(body * wobble);
      }
      return { energies, quietRun, loudRun };
    });

export const starterInputFull = (): fc.Arbitrary<StarterInput> =>
  starterInput().chain((base) =>
    fc.record({
      recordStyle: fc.option(fc.constantFrom(...STARTER_STYLES), { nil: undefined }),
      lanes: fc.option(
        fc.uniqueArray(
          fc.record({
            kind: fc.constantFrom(...STARTER_KINDS),
            greyed: fc.boolean(),
            extras: fc.option(
              beatMap({ maxBeats: 300 }).chain((beats) =>
                loudnessProfile({ minBeats: beats.length, maxBeats: beats.length }).map(
                  (lc) => ({
                    beats,
                    energies: lc.energies,
                    durationSeconds: (beats[beats.length - 1] as number) + 1,
                  }),
                ),
              ),
              { nil: undefined },
            ),
            durationSeconds: fc.option(fc.double({ min: 1, max: 60, noNaN: true, noDefaultInfinity: true }), { nil: null }),
            rms: fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
            slices: fc.constantFrom(
              null,
              [] as { start: number; end: number }[],
              [
                { start: 0, end: 1 },
                { start: 1, end: 2.5 },
                { start: 2.5, end: 4 },
              ],
            ),
          }),
          { selector: (l) => l.kind, maxLength: STARTER_KINDS.length },
        ),
        { nil: undefined },
      ),
    }).map((extra) => {
      const out: StarterInput = { ...base };
      if (extra.recordStyle !== undefined) out.recordStyle = extra.recordStyle;
      if (extra.lanes !== undefined) {
        out.lanes = extra.lanes.map(({ extras, ...lane }) => ({ ...lane, ...(extras ?? {}) }));
      }
      return out;
    }),
  );

/** A Starter input with no Beat_Map on any Lane (the Fallback_Starter path). */
export const starterInputNoBeatMap = (): fc.Arbitrary<StarterInput> =>
  starterInputFull().map((base) => ({
    ...base,
    lanes: (base.lanes ?? []).map(({ beats: _b, energies: _e, ...rest }) => rest),
  }));

/** Stems of a Starter input, each with an optional `tempoBpm` (20..400, so some need folding). */
export const starterInputNoBeatMapTempo = (): fc.Arbitrary<StarterInput> =>
  fc.tuple(starterInputNoBeatMap(), fc.array(fc.option(fc.double({ min: 20, max: 400, noNaN: true, noDefaultInfinity: true }), { nil: undefined }), { maxLength: 6 })).map(
    ([base, bpms]) => ({
      ...base,
      stems: base.stems.map((s, i) => {
        const bpm = bpms[i];
        return bpm === undefined ? { ...s } : { ...s, tempoBpm: bpm };
      }),
    }),
  );

/** A Starter input whose Lanes carry a Beat_Map too short to be usable (under 33 beats). */
export const starterInputShortBeatMap = (): fc.Arbitrary<StarterInput> =>
  fc.tuple(starterInputNoBeatMap(), fc.array(beatMap({ minBeats: 2, maxBeats: 32 }), { minLength: 1, maxLength: 6 })).map(
    ([base, maps]) => ({
      ...base,
      lanes: (base.lanes ?? []).map((l, i) => ({ ...l, beats: maps[i % maps.length] as number[] })),
    }),
  );

// song-builder (task 22.3): the Mutation_Amount of `mutatePatch`.
export const mutationAmount = (): fc.Arbitrary<"small" | "medium" | "wild"> =>
  fc.constantFrom("small" as const, "medium" as const, "wild" as const);

// ---------------------------------------------------------------------------
// guest-spirits: guests, banks that borrow, Projects with guests, listings.
// Ids are longer than 24 characters, so they never equal a generated host record id.
// ---------------------------------------------------------------------------
import type { GuestEntry } from "../../src/app/audio/guestEntry.js";
import type { ListItem } from "../../src/app/api/index.js";
import type { ProjectFileV2 } from "../../src/app/audio/projectSchema.js";

export const GUEST_POOL = [
  "borrowed-record-number-one-aaaaaaaa",
  "borrowed-record-number-two-bbbbbbbb",
  "borrowed-record-number-three-cccccc",
  "borrowed-record-number-four-dddddddd",
] as const;
const GUEST_KINDS = ["voice", "band", "instrument-piano", "instrument-cornet"] as const;

/** A Guest_Entry with the given id: plain-text title and artist, 1 to 3 distinct kinds. */
export const guestEntry = (id: string): fc.Arbitrary<GuestEntry> =>
  fc.record({
    id: fc.constant(id),
    title: fc.stringMatching(/^[A-Z][a-z]{2,10}( [A-Z][a-z]{2,10}){0,2}$/),
    artist: fc.stringMatching(/^[A-Z][a-z]{2,10} [A-Z][a-z]{2,10}$/),
    stems: fc.uniqueArray(fc.constantFrom(...GUEST_KINDS), { minLength: 1, maxLength: 3 }),
  });

/** A version 5 Project whose filled Pads borrow from 0 to 4 guests, with the guest list in first-use order. */
export const guestProject = (): fc.Arbitrary<ProjectFile> =>
  fc
    .tuple(projectFile(), fc.integer({ min: 0, max: 4 }), fc.integer({ min: 0, max: 1000 }))
    .chain(([p, n, seed]) =>
      fc.tuple(...Array.from({ length: n }, (_, i) => guestEntry(GUEST_POOL[i] as string))).map((entries) => {
        let counter = seed;
        const used: string[] = [];
        const banks = p.banks.map((b) => ({
          ...b,
          pads: b.pads.map((pad) => {
            if (pad === null || n === 0) return pad;
            counter += 1;
            const pick = counter % (n + 1); // 0 is the host
            if (pick === 0) return pad;
            const g = entries[pick - 1] as GuestEntry;
            if (!used.includes(g.id)) used.push(g.id);
            return { ...pad, slice: { ...pad.slice, lane: g.stems[0] as string, record: g.id } };
          }),
        }));
        // Every borrowed kind must be in its entry's stems: the lane was set from stems[0].
        const guests = used.map((id) => entries.find((e) => e.id === id) as GuestEntry);
        return { ...p, banks, guests };
      }),
    );

/** A version 2 Project: the current one with no guests, no mix, no intro and no ending, as an older file holds it. */
export const projectFileV2 = (): fc.Arbitrary<ProjectFileV2> =>
  projectFile().map(({ guests: _g, mix: _m, intro: _i, ending: _e, ...rest }) => ({ ...rest, schemaVersion: 2 as const }));

/** Crate listings that mix cleared and arriving records, with some records repeated across crates. */
export const listItem = (): fc.Arbitrary<ListItem> =>
  fc
    .record({
      id: fc.stringMatching(/^[a-z0-9]{1,12}$/),
      artist: fc.stringMatching(/^[A-Z][a-z]{2,8}( [A-Z][a-z]{2,8})?$/),
      title: fc.stringMatching(/^[A-Z][a-z]{2,8}( [A-Za-z]{2,8}){0,2}$/),
      year: fc.integer({ min: 1900, max: 1930 }),
      style: fc.constantFrom("blues", "hot jazz", "dance band", "old time", "stage"),
      cleared: fc.boolean(),
      note: fc.option(fc.constant("mild language"), { nil: undefined }),
    })
    .map(({ cleared, note, ...r }): ListItem => {
      const item: ListItem = cleared
        ? { ...r, status: "cleared" }
        : { ...r, status: "arriving", freeOn: "2027-01-01" };
      if (note !== undefined) item.contentNote = note;
      return item;
    });
export const crateListings = (): fc.Arbitrary<{ crate: string; name: string; records: ListItem[] }[]> =>
  fc.array(
    fc.record({
      crate: fc.constantFrom("blues", "hot-jazz", "dance-band", "old-time", "stage-and-parlor"),
      name: fc.constantFrom("Blues", "Hot Jazz", "Dance Band", "Old Time", "Stage and Parlor"),
      records: fc.array(listItem(), { maxLength: 8 }),
    }),
    { maxLength: 5 },
  );

// ---------------------------------------------------------------------------
// song-shelf (task 2.2). Shelf_Index values and shelf-operation sequences.
// ---------------------------------------------------------------------------
import { SHELF_CAP, emptyShelf } from "../../src/app/audio/shelf.js";
import type { ShelfForm, ShelfIndex, ShelfRow } from "../../src/app/audio/shelf.js";

const shelfForm = fc.constantFrom<ShelfForm>("blues", "aaba", "verse-chorus", "starter", null);

/** A valid Shelf_Index: 0 to SHELF_CAP rows, ids below nextSeq, an active row when non-empty. */
export const shelfIndex = (recordId: string = "rec-1"): fc.Arbitrary<ShelfIndex> =>
  fc
    .tuple(
      fc.integer({ min: 0, max: SHELF_CAP }),
      fc.integer({ min: 0, max: 20 }),
      fc.integer({ min: 1, max: 40 }),
      fc.nat(SHELF_CAP),
    )
    .chain(([count, gap, nextTake, pick]) =>
      fc
        .array(
          fc.record({
            name: fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 ]{0,38}[A-Za-z0-9]$/),
            take: fc.option(fc.integer({ min: 1, max: 9999 }), { nil: null }),
            form: shelfForm,
            bars: fc.integer({ min: 0, max: 64 }),
            editedAt: fc.integer({ min: 0, max: 2_000_000_000_000 }),
          }),
          { minLength: count, maxLength: count },
        )
        .map((rows): ShelfIndex => {
          const songs: ShelfRow[] = rows.map((r, i) => ({ id: `s${(i + 1) * (gap + 1)}`, ...r }));
          const maxSeq = songs.length === 0 ? 0 : Math.max(...songs.map((s) => Number(s.id.slice(1))));
          const active = songs.length === 0 ? null : (songs[pick % songs.length] as ShelfRow).id;
          return { ...emptyShelf(recordId), active, nextTake, nextSeq: maxSeq + 1 + gap, songs };
        }),
    );

export type ShelfOpSpec =
  | { op: "addTake"; form: ShelfForm; bars: number; at: number }
  | { op: "duplicate"; pick: number; at: number }
  | { op: "rename"; pick: number; raw: string }
  | { op: "switch"; pick: number }
  | { op: "delete"; pick: number }
  | { op: "touch"; pick: number; bars: number; at: number };

/** 0 to 30 operations; `pick` is an index into the current rows (wrapped), so most hit a real song. */
export const shelfOps = (): fc.Arbitrary<ShelfOpSpec[]> => {
  const at = fc.integer({ min: 0, max: 2_000_000_000_000 });
  const pick = fc.nat(100);
  return fc.array(
    fc.oneof(
      fc.record({ op: fc.constant("addTake" as const), form: shelfForm, bars: fc.integer({ min: 0, max: 64 }), at }),
      fc.record({ op: fc.constant("duplicate" as const), pick, at }),
      fc.record({
        op: fc.constant("rename" as const),
        pick,
        raw: fc.oneof(fc.stringMatching(/^ {0,2}[A-Za-z0-9 ]{0,45} {0,2}$/), fc.string({ maxLength: 60 })),
      }),
      fc.record({ op: fc.constant("switch" as const), pick }),
      fc.record({ op: fc.constant("delete" as const), pick }),
      fc.record({ op: fc.constant("touch" as const), pick, bars: fc.integer({ min: 0, max: 64 }), at }),
    ),
    { maxLength: 30 },
  );
};

// ---- better-songs 4.3: RoleCandidate generators (P136, P137) ----
import type { RoleCandidate } from "../../src/app/audio/starterRoles.js";
/** Non-overlapping Passages (16 beats apart, 16 long) with consistent flags; means come from a small set so ties occur. */
export const roleCandidatesP136 = (opts: { min?: number; max?: number; voice: boolean; distinctLoud?: boolean }): fc.Arbitrary<RoleCandidate[]> =>
  fc
    .array(
      fc.record({
        voiceMean: fc.integer({ min: 0, max: 4 }),
        bandMean: fc.integer({ min: 0, max: 4 }),
        instrumentMean: fc.integer({ min: 0, max: 4 }),
        quiet: fc.boolean(),
        sound: fc.boolean(),
      }),
      { minLength: opts.min ?? 1, maxLength: opts.max ?? 8 },
    )
    .map((rows) =>
      rows.map((r, i): RoleCandidate => {
        const quiet = opts.voice ? r.quiet : true;
        const startBeat = i * 16;
        const bandMean = opts.distinctLoud ? i + 1 : r.bandMean;
        return {
          passage: { startBeat, endBeat: startBeat + 16, start: startBeat / 2, end: (startBeat + 16) / 2, lengthBars: 4 },
          voiceMean: opts.voice ? r.voiceMean : 0,
          bandMean,
          instrumentMean: opts.distinctLoud ? 0 : r.instrumentMean,
          everyVoiceBarQuiet: quiet,
          hasInstrumentSound: r.sound && (opts.distinctLoud ? false : r.instrumentMean > 0),
          firstVoicedBeat: quiet ? null : startBeat,
        };
      }),
    );

// better-songs (task 8.2): a StarterInput whose band Beat_Lane has a usable beat map, so `buildStarter`
// takes the Beat_Map path. The lane carries beats, durationSeconds (from just past the first beat to well
// past the last one) and per-interval energies. `recordStyle` is blues about half the time.
export interface UsableStarterCase {
  input: StarterInput;
  beats: readonly number[];
  durationSeconds: number;
}

export const starterInputUsable = (): fc.Arbitrary<UsableStarterCase> =>
  fc
    .tuple(
      beatMap({ minBeats: 33, maxBeats: 400 }),
      fc.double({ min: 0.5, max: 1.3, noNaN: true, noDefaultInfinity: true }),
      fc.double({ min: 60, max: 180, noNaN: true, noDefaultInfinity: true }),
      fc.constantFrom<string | undefined>("blues", "blues", "dance-band", "hot-jazz", undefined),
      fc.integer({ min: 1, max: 6 }),
      fc.boolean(),
      fc.integer({ min: 0, max: 0xffffffff }),
    )
    .map(([beats, frac, tempo, style, take, withVoice, seed]) => {
      const last = beats[beats.length - 1] as number;
      const durationSeconds = Math.max(last * frac, (beats[0] as number) + 0.1);
      const next = seededUnit(seed);
      const energies = beats.slice(1).map(() => 0.001 + next() * 0.3);
      const lane = (kind: string) => ({ kind, greyed: false, beats, durationSeconds, energies, slices: null, rms: 0.1 });
      const lanes = withVoice ? [lane("band"), lane("voice")] : [lane("band")];
      const stems = withVoice
        ? [{ kind: "band", greyed: false }, { kind: "voice", greyed: false }]
        : [{ kind: "band", greyed: false }];
      const input: StarterInput = { recordKey: null, tempo, phrase: null, stems, lanes, take, recordId: `rec-${seed}` };
      if (style !== undefined) input.recordStyle = style;
      return { input, beats, durationSeconds };
    });

// better-songs (task 8.3): a StarterInput whose voice and band Lanes both carry a usable Beat_Map and
// Loudness_Profile, with the pad-bank inputs (slices, rms) filled, so buildStarter takes the planner path.
export const starterInputWithBeatMap = (): fc.Arbitrary<StarterInput> =>
  fc
    .record({
      tempo: fc.integer({ min: 60, max: 180 }),
      beats: beatMap({ minBeats: 40, maxBeats: 300 }),
      style: fc.constantFrom(...STARTER_STYLES),
      take: fc.integer({ min: 1, max: 8 }),
      recordId: fc.stringMatching(/^[a-z0-9-]{1,24}$/),
      hasPhrase: fc.boolean(),
    })
    .chain((r) =>
      loudnessProfile({ minBeats: r.beats.length, maxBeats: r.beats.length }).map((lc): StarterInput => {
        const duration = (r.beats[r.beats.length - 1] as number) + 1;
        const lane = (kind: string) => ({
          kind,
          greyed: false,
          beats: r.beats,
          durationSeconds: duration,
          energies: lc.energies,
          slices: [
            { start: 0, end: 1 },
            { start: 1, end: 2.5 },
          ],
          rms: 0.2,
        });
        return {
          recordKey: null,
          tempo: r.tempo,
          phrase: r.hasPhrase ? { start: 1, end: 4 } : null,
          stems: [
            { kind: "voice", greyed: false },
            { kind: "band", greyed: false },
            { kind: "original", greyed: false },
          ],
          lanes: [lane("voice"), lane("band"), (({ energies: _e, ...rest }) => rest)(lane("original"))],
          recordStyle: r.style,
          take: r.take,
          recordId: r.recordId,
        };
      }),
    );

// better-songs (task 9.4): like starterInputWithBeatMap, but the record has 160 to 400 beats with voice and
// band energies, so eight Takes have room to choose different Passages. `take` is set by the test.
export const starterInputLongRecord = (): fc.Arbitrary<StarterInput> =>
  fc
    .record({
      tempo: fc.integer({ min: 60, max: 180 }),
      beats: beatMap({ minBeats: 160, maxBeats: 400 }),
      style: fc.constantFrom(...STARTER_STYLES),
      recordId: fc.stringMatching(/^[a-z0-9-]{1,24}$/),
    })
    .chain((r) =>
      loudnessProfile({ minBeats: r.beats.length, maxBeats: r.beats.length }).map((lc): StarterInput => {
        const duration = (r.beats[r.beats.length - 1] as number) + 1;
        const lane = (kind: string) => ({
          kind,
          greyed: false,
          beats: r.beats,
          durationSeconds: duration,
          energies: lc.energies,
          slices: [
            { start: 0, end: 1 },
            { start: 1, end: 2.5 },
          ],
          rms: 0.2,
        });
        return {
          recordKey: null,
          tempo: r.tempo,
          phrase: null,
          stems: [
            { kind: "voice", greyed: false },
            { kind: "band", greyed: false },
          ],
          lanes: [lane("voice"), lane("band")],
          recordStyle: r.style,
          recordId: r.recordId,
        };
      }),
    );

// better-songs (task 13.7): a record whose band and voice Lanes share a Beat_Map that drifts in tempo
// (a linear ramp of up to +/-35 percent over the record, plus up to 6 percent jitter), so the 1% filter
// has to reject Passages. 160 to 400 beats, voice and band energies, `take` 1..8 set by the generator.
export const starterInputDrifting = (): fc.Arbitrary<StarterInput> =>
  fc
    .record({
      tempo: fc.integer({ min: 60, max: 180 }),
      count: fc.integer({ min: 160, max: 400 }),
      bpm: fc.double({ min: 70, max: 160, noNaN: true, noDefaultInfinity: true }),
      drift: fc.double({ min: -0.35, max: 0.35, noNaN: true, noDefaultInfinity: true }),
      jitter: fc.double({ min: 0, max: 0.06, noNaN: true, noDefaultInfinity: true }),
      seed: fc.integer({ min: 0, max: 0xffffffff }),
      style: fc.constantFrom(...STARTER_STYLES),
      take: fc.integer({ min: 1, max: 8 }),
    })
    .chain((r) => {
      const next = seededUnit(r.seed);
      const beats: number[] = [0.5];
      for (let i = 1; i < r.count; i++) {
        const period = (60 / r.bpm) / (1 + r.drift * (i / r.count));
        beats.push((beats[i - 1] as number) + period * (1 + (next() * 2 - 1) * r.jitter));
      }
      return loudnessProfile({ minBeats: beats.length, maxBeats: beats.length }).map((lc): StarterInput => {
        const duration = (beats[beats.length - 1] as number) + 1;
        const lane = (kind: string) => ({
          kind,
          greyed: false,
          beats,
          durationSeconds: duration,
          energies: lc.energies,
          slices: [
            { start: 0, end: 1 },
            { start: 1, end: 2.5 },
          ],
          rms: 0.2,
        });
        return {
          recordKey: null,
          tempo: r.tempo,
          phrase: null,
          stems: [
            { kind: "voice", greyed: false },
            { kind: "band", greyed: false },
          ],
          lanes: [lane("voice"), lane("band")],
          recordStyle: r.style,
          take: r.take,
          recordId: `drift-${r.seed}`,
        };
      });
    });

// better-songs (task 13.6): RoleCandidates whose Passages may overlap in time, with and without Room (R2.10).
// room: true  -> four disjoint 16-beat Passages (0, 16, 32, 48) plus 0 to 6 extras of 16 or 32 beats at any
//                multiple of 4 up to beat 80, so Room always exists and the Passages often overlap.
// room: false -> a map just long enough for two 32-beat Passages: 4 to 9 distinct 32-beat Passages starting at
//                0, 4, ... 32. At most two of them are disjoint, so there is never Room.
const overlapRow = fc.record({
  voiceMean: fc.integer({ min: 0, max: 4 }),
  bandMean: fc.integer({ min: 0, max: 4 }),
  instrumentMean: fc.integer({ min: 0, max: 4 }),
  quiet: fc.boolean(),
  sound: fc.boolean(),
});
type OverlapRow = {
  voiceMean: number;
  bandMean: number;
  instrumentMean: number;
  quiet: boolean;
  sound: boolean;
};
const overlapCandidate = (voice: boolean, startBeat: number, len: 16 | 32, r: OverlapRow): RoleCandidate => {
  const quiet = voice ? r.quiet : true;
  return {
    passage: {
      startBeat,
      endBeat: startBeat + len,
      start: startBeat / 2,
      end: (startBeat + len) / 2,
      lengthBars: (len / 4) as 4 | 8,
    },
    voiceMean: voice ? r.voiceMean : 0,
    bandMean: r.bandMean,
    instrumentMean: r.instrumentMean,
    everyVoiceBarQuiet: quiet,
    hasInstrumentSound: r.sound && r.instrumentMean > 0,
    firstVoicedBeat: quiet ? null : startBeat,
  };
};

export const roleCandidatesLayout = (opts: { voice: boolean; room: boolean }): fc.Arbitrary<RoleCandidate[]> => {
  if (opts.room) {
    return fc
      .tuple(
        fc.array(overlapRow, { minLength: 4, maxLength: 4 }),
        fc.array(
          fc.tuple(fc.integer({ min: 0, max: 20 }), fc.constantFrom<16 | 32>(16, 32), overlapRow),
          { maxLength: 6 },
        ),
      )
      .map(([base, extras]) => {
        const out = base.map((r, i) => overlapCandidate(opts.voice, i * 16, 16, r));
        const seen = new Set(out.map((c) => `${c.passage.startBeat}:${c.passage.endBeat}`));
        for (const [s, len, r] of extras) {
          const c = overlapCandidate(opts.voice, s * 4, len, r);
          const k = `${c.passage.startBeat}:${c.passage.endBeat}`;
          if (!seen.has(k)) {
            seen.add(k);
            out.push(c);
          }
        }
        return out;
      });
  }
  return fc
    .uniqueArray(fc.integer({ min: 0, max: 8 }), { minLength: 4, maxLength: 9 })
    .chain((starts) =>
      fc
        .array(overlapRow, { minLength: starts.length, maxLength: starts.length })
        .map((rows) => starts.map((s, i) => overlapCandidate(opts.voice, s * 4, 32, rows[i] as OverlapRow))),
    );
};
