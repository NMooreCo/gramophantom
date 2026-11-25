// Takes of the starter (song-shelf R6 to R8). Pure: no I/O, no DOM, no clock, no Math.random.
// Take 1 is the existing starter path and has no plan here: `takePlan` returns null for it.
// A Take above 1 is a plan drawn from its own PRNG, so Take 1's draws are never touched.
import { hashSeed, mulberry32 } from "./prng.js";
import { formatRecordKey } from "./recordKey.js";
import { starterFormOf, starterSections } from "./starterChords.js";
import type { StarterForm } from "./starterChords.js";
import type { StarterInput } from "./starter.js";

export const MAX_TAKE = 9999;
/** A Take is at most this many Bars and Sections (song-shelf R7.12). */
export const TAKE_MAX_BARS = 64;
export const TAKE_MAX_SECTIONS = 24;

/** A finite whole number from 1 to 9999, else 1 (R6.1, R6.2). */
export function normalizeTake(raw: unknown): number {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= MAX_TAKE ? raw : 1;
}

/** Drum hits per voice, indexed like DRUM_VOICES: kick, snare, closed-hat, open-hat, clap. Steps 0 to 15. */
export type DrumHits = readonly (readonly number[])[];

// Index 0 of each table is today's pattern in starter.ts (INTRO_HITS, VERSE_HITS, CHORUS_HITS).
export const INTRO_PATTERNS: readonly DrumHits[] = [
  [[0, 8], [], [0, 4, 8, 12], [], []],
  [[0], [], [0, 4, 8, 12], [], []],
  [[0, 8], [], [2, 6, 10, 14], [], []],
  [[0, 10], [12], [0, 4, 8, 12], [], []],
];
export const VERSE_PATTERNS: readonly DrumHits[] = [
  [[0, 8], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [], []],
  [[0, 8], [4, 12], [0, 4, 8, 12], [], []],
  [[0, 3, 8], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [], []],
  [[0, 8, 10], [4, 12], [2, 6, 10, 14], [14], []],
];
export const CHORUS_PATTERNS: readonly DrumHits[] = [
  [[0, 6, 8, 10], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [14], [4, 12]],
  [[0, 4, 8, 12], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [14], [4, 12]],
  [[0, 6, 8, 10], [4, 12], [0, 4, 8, 12], [2, 10], [4, 12]],
  [[0, 3, 6, 8, 11], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [6, 14], [12]],
];

/** A layout: [sceneIndex, bars] per Section. Scenes: 0 Intro, 1 Verse, 2 Chorus, 3 Break. */
export type Layout = readonly (readonly [sceneIndex: number, bars: number])[];
export interface VariantEntry {
  readonly form: StarterForm;
  readonly sections: Layout;
}

const sameLayout = (a: Layout, b: Layout): boolean =>
  a.length === b.length && a.every((s, i) => s[0] === b[i]?.[0] && s[1] === b[i]?.[1]);

function buildLayout(intro: number, pairs: number, verse: number, chorus: number, brk: number, outro: number): Layout {
  const out: [number, number][] = [[0, intro]];
  for (let p = 0; p < pairs; p++) {
    out.push([1, verse], [2, chorus]);
    if (brk > 0 && p + 1 === Math.floor(pairs / 2)) out.push([3, brk]);
  }
  if (outro > 0) out.push([0, outro]);
  return out;
}

function layoutsFor(shapes: readonly (readonly [number, number])[], pairCounts: readonly number[], take1: Layout): Layout[] {
  const out: Layout[] = [];
  for (const intro of [2, 4])
    for (const pairs of pairCounts)
      for (const [verse, chorus] of shapes)
        for (const brk of [0, 2, 4])
          for (const outro of [0, 2]) {
            const sections = buildLayout(intro, pairs, verse, chorus, brk, outro);
            const bars = sections.reduce((n, s) => n + s[1], 0);
            if (bars > TAKE_MAX_BARS || sections.length > TAKE_MAX_SECTIONS) continue;
            if (sameLayout(sections, take1)) continue;
            out.push(sections);
          }
  return out;
}

const BLUES_TAKE_1 = starterSections("blues");
const OTHER_TAKE_1 = starterSections("verse-chorus");

/** Blues: Pairs of a 4-Bar Verse and an 8-Bar Chorus, so every Pair is one whole 12-bar cycle. */
const BLUES_TABLE: readonly VariantEntry[] = layoutsFor([[4, 8]], [2, 3], BLUES_TAKE_1).map((sections) => ({
  form: "blues" as const,
  sections,
}));

/** AABA (Pairs of one 8-bar or 16-bar phrase) and verse and chorus (lengths 4 or 8). */
const OTHER_TABLE: readonly VariantEntry[] = [
  ...layoutsFor(
    [
      [4, 4],
      [8, 8],
    ],
    [2, 3, 4],
    OTHER_TAKE_1,
  ).map((sections) => ({ form: "aaba" as const, sections })),
  ...layoutsFor(
    [
      [4, 4],
      [8, 4],
      [4, 8],
      [8, 8],
    ],
    [2, 3, 4],
    OTHER_TAKE_1,
  ).map((sections) => ({ form: "verse-chorus" as const, sections })),
];

/** The Variant_Table of a family: every layout except Take 1's (R7.4). */
export function variantTable(family: "blues" | "other"): readonly VariantEntry[] {
  return family === "blues" ? BLUES_TABLE : OTHER_TABLE;
}

const MELODY_IDS = [
  "music-box-nursery-dust",
  "music-box-attic-lullaby",
  "theremin-gramophone-moan",
  "theremin-candle-flicker",
  "parlour-organ-sunday-parlour",
] as const;
const MELODY_SAMPLER_IDS = ["sampler-dust-on-the-needle"] as const;
const BASS_IDS = ["upright-bass-cellar-floor", "upright-bass-creaking-stair"] as const;
const BASS_SAMPLER_IDS = ["sampler-candle-stub"] as const;

/** Every Factory_Preset id a plan can name, for the test that checks they exist. */
export const TAKE_PRESET_IDS: readonly string[] = [...MELODY_IDS, ...MELODY_SAMPLER_IDS, ...BASS_IDS, ...BASS_SAMPLER_IDS];

export interface TakePlan {
  readonly take: number;
  readonly form: StarterForm;
  /** [sceneIndex, bars] per Section, from the Variant_Table. */
  readonly sections: Layout;
  /** The live spirit that holds the phrase and plays the intro, or null when none is live. */
  readonly lead: string | null;
  readonly bassId: string;
  readonly melodyId: string;
  /** Seed for the take PRNG that `bassPart` and `melodyPart` draw their notes from. */
  readonly noteSeed: number;
  /** Four picks from 1 to 8. */
  readonly padPicks: readonly number[];
  /** Drum pattern index (0 to 3) for the Intro, Verse and Chorus Scenes. */
  readonly drumVariant: readonly [intro: number, verse: number, chorus: number];
  /** Fill seeds (uint32) for the Sections that end a Pair: a Chorus not followed by another Chorus. */
  readonly fills: readonly { readonly section: number; readonly seed: number }[];
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** The smallest step from 5 that is coprime with n, so that up to 7 entries of the walk are distinct. */
export function walkStep(n: number): number {
  let s = 5;
  while (gcd(s, n) !== 1) s++;
  return s;
}

/** The table entry index for a Take above 1: `(start + (take - 2) * step) mod n`. */
export function walkIndex(start: number, take: number, n: number): number {
  return (start + (take - 2) * walkStep(n)) % n;
}

function inputSeed(input: StarterInput): number {
  const key = input.recordKey;
  return hashSeed(
    "starter",
    key === null ? "none" : formatRecordKey(key),
    input.tempo,
    input.phrase === null ? -1 : input.phrase.start,
    input.phrase === null ? -1 : input.phrase.end,
    ...input.stems.flatMap((s) => [s.kind, s.greyed ? 1 : 0]),
  );
}

const uint32 = (rng: () => number): number => Math.floor(rng() * 4294967296) >>> 0;
const pick = <T>(rng: () => number, list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(rng() * list.length))] as T;

/**
 * The plan for a Take, or null for Take 1 (the existing path runs unchanged).
 * Reads only the input's key, tempo, phrase, stems and crate; never writes to it.
 */
export function takePlan(input: StarterInput, takeNumber: number): TakePlan | null {
  const take = normalizeTake(takeNumber);
  if (take === 1) return null;

  // Live kinds as `buildStarter` finds them: the first entry of a kind wins its place, any greyed flag greys it.
  const kinds: string[] = [];
  const greyed = new Map<string, boolean>();
  for (const s of input.stems) {
    if (!greyed.has(s.kind)) kinds.push(s.kind);
    greyed.set(s.kind, (greyed.get(s.kind) ?? false) || s.greyed);
  }
  const liveKinds = kinds.filter((k) => greyed.get(k) !== true && k !== "original");
  const candidates = [
    ...["voice", "band"].filter((k) => liveKinds.includes(k)),
    ...(greyed.get("original") !== true ? ["original"] : []),
    ...liveKinds.filter((k) => k !== "voice" && k !== "band"),
  ];

  const seed = inputSeed(input);
  const rng = mulberry32(hashSeed("take", seed, take));
  const phraseOk =
    input.phrase !== null && Number.isFinite(input.phrase.start) && Number.isFinite(input.phrase.end) && input.phrase.start < input.phrase.end;

  const lead = candidates.length > 0 ? pick(rng, candidates) : null;
  const hasPhrase = phraseOk && lead !== null;

  const blues = starterFormOf(input.recordStyle) === "blues";
  const table = variantTable(blues ? "blues" : "other");
  const start = hashSeed("take-layout", seed) % table.length;
  const entry = table[walkIndex(start, take, table.length)] as VariantEntry;

  const melodyId = pick(rng, hasPhrase ? [...MELODY_IDS, ...MELODY_SAMPLER_IDS] : MELODY_IDS);
  const bassId = pick(rng, hasPhrase ? [...BASS_IDS, ...BASS_SAMPLER_IDS] : BASS_IDS);
  const padPicks = [0, 1, 2, 3].map(() => 1 + Math.min(7, Math.floor(rng() * 8)));
  const drumVariant: [number, number, number] = [
    Math.floor(rng() * 4),
    Math.floor(rng() * 4),
    Math.floor(rng() * 4),
  ];
  const noteSeed = uint32(rng);

  const fills: { section: number; seed: number }[] = [];
  entry.sections.forEach(([scene], i) => {
    if (scene !== 2 || entry.sections[i + 1]?.[0] === 2) return;
    const seedValue = uint32(rng);
    if (rng() < 0.5) fills.push({ section: i, seed: seedValue });
  });

  return { take, form: entry.form, sections: entry.sections, lead, bassId, melodyId, noteSeed, padPicks, drumVariant, fills };
}
