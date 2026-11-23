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
