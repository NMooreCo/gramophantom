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
