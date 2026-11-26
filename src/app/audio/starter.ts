// The starter arrangement: four Scenes and a 6-Section Song built from one record.
// Pure: no I/O, no DOM, no clock, no Math.random. Every choice comes from a seeded PRNG.
import { FACTORY_PRESETS } from "./factoryPresets.js";
import type { Patch } from "./patchSchema.js";
import type { PhraseSelection } from "./chop.js";
import { DRUM_VOICES, STEPS } from "./grid.js";
import type { Pattern } from "./grid.js";
import { hashSeed, mulberry32 } from "./prng.js";
import { formatRecordKey } from "./recordKey.js";
import type { RecordKey } from "./recordKey.js";
import { scaleRows } from "./scale.js";
import { MELODY_RANGE, emptyScene } from "./sceneModel.js";
import type { LaneSceneState, Scene, ScenePhrase } from "./sceneModel.js";
import { addSection, setSectionOverrides } from "./songTimeline.js";
import { starterChords, starterFormOf, starterSections } from "./starterChords.js";
import { CHORUS_PATTERNS, INTRO_PATTERNS, VERSE_PATTERNS, takePlan } from "./starterTake.js";
import type { Song } from "./songTimeline.js";
import type { Bars, RollNote, SynthPart } from "./rollNotes.js";
import type { PadStepRow } from "./padStepRow.js";
import { buildStarterBanks } from "./starterBanks.js";
import type { StarterLane } from "./starterBanks.js";
import type { PadBank } from "./padBank.js";

/** A stem kind as the table names its Lane: "voice", "band", "original" (the Reference_Lane) or "instrument-<name>". */
export type StarterStemKind = string;

export interface StarterInput {
  recordKey: RecordKey | null;
  tempo: number; // 60..180
  phrase: PhraseSelection | null;
  stems: readonly { kind: StarterStemKind; greyed: boolean }[];
  /**
   * the-program R7: what the App measured on the decoded Lanes (length, RMS and transient slices).
   * Absent or missing a kind: that Lane is sliced in 16 equal slices of the stretch.
   */
  lanes?: readonly StarterLane[];
  /** first-visit R2: the record's crate key (lues, dance-band, ...). It picks the chord progression only. */
  recordStyle?: string;
  /** song-shelf R6: the Take_Number. Absent, 1 or invalid is Take 1, the existing path. */
  take?: number;
}

export interface Starter {
  scenes: readonly Scene[]; // 4: Intro, Verse, Chorus, Break (slots A to D)
  song: Song; // 6 Sections: 20 Bars, or 28 for a blues starter
  patches: readonly Patch[]; // the Factory_Presets the parts use
  noKey: boolean;
  /** the-program R7: banks from the record's own Lanes (always at least one). */
  banks: readonly PadBank[];
}

export const STARTER_SCENE_NAMES = ["Intro", "Verse", "Chorus", "Break"] as const;
/** [sceneIndex, bars] for the 6 Sections of the verse-chorus and AABA starters (20 Bars). Blues uses `starterSections("blues")`. */
export const STARTER_SECTIONS: readonly (readonly [number, number])[] = [
  [0, 2],
  [1, 4],
  [2, 4],
  [3, 2],
  [1, 4],
  [2, 4],
];

export const BASS_RANGE = { min: 28, max: 55 } as const;
// Defined in sceneModel.ts so that melodyPartIndex can live there without importing this module.
export { MELODY_RANGE };

const NO_KEY: RecordKey = { tonic: 0, mode: "major", cents: 0 }; // the fixed C major pitch set
const REFERENCE = "original";

const PRESET_BASS_UPRIGHT = "upright-bass-cellar-floor";
const PRESET_BASS_SAMPLER = "sampler-candle-stub";
const PRESET_MELODY_THEREMIN = "theremin-gramophone-moan";
const PRESET_MELODY_MUSIC_BOX = "music-box-nursery-dust";

// Drum tables, indexed like DRUM_VOICES: kick, snare, closed-hat, open-hat, clap.
const INTRO_HITS: readonly (readonly number[])[] = [[0, 8], [], [0, 4, 8, 12], [], []];
const VERSE_HITS: readonly (readonly number[])[] = [
  [0, 8],
  [4, 12],
  [0, 2, 4, 6, 8, 10, 12, 14],
  [],
  [],
];
const CHORUS_HITS: readonly (readonly number[])[] = [
  [0, 6, 8, 10],
  [4, 12],
  [0, 2, 4, 6, 8, 10, 12, 14],
  [14],
  [4, 12],
];

function patternOf(hits: readonly (readonly number[])[]): Pattern {
  return DRUM_VOICES.map((_, v) => {
    const row = Array.from({ length: STEPS }, () => false);
    for (const s of hits[v] ?? []) row[s] = true;
    return row;
  });
}

function lane(mute: boolean, solo = false): LaneSceneState {
  return { mute, solo, locked: false };
}

function phraseUsable(p: PhraseSelection | null): p is PhraseSelection {
  return p !== null && Number.isFinite(p.start) && Number.isFinite(p.end) && p.start < p.end;
}

function presetPatch(id: string): Patch {
  const preset = FACTORY_PRESETS.find((f) => f.id === id);
  if (preset === undefined) throw new Error(`missing Factory_Preset ${id}`);
  return structuredClone(preset.patch);
}

function pickIndex(rng: () => number, n: number): number {
  return Math.min(n - 1, Math.floor(rng() * n));
}

function bassPart(patchId: string, rows: readonly number[], root: number, snap: SynthPart["snapMode"], rng: () => number): SynthPart {
  const bars: Bars = 2;
  const offsets = [0, 2, 4, 0];
  const rootIdx = Math.max(0, rows.findIndex((r) => r % 12 === root));
  const notes: RollNote[] = [];
  for (let i = 0; i < 8; i++) {
    const off = i % 2 === 0 ? 0 : (offsets[pickIndex(rng, offsets.length)] as number);
    const idx = Math.min(rows.length - 1, rootIdx + off);
    notes.push({ pitch: rows[idx] as number, step: i * 4, length: 3, velocity: i % 4 === 0 ? 100 : 84 });
  }
  // first-visit R2.12: every starter bass part follows the chords, Upright or Sampler.
  return { patchId, volume: 80, mute: false, snapMode: snap, bars, notes, followChords: true };
}

function melodyPart(patchId: string, rows: readonly number[], root: number, snap: SynthPart["snapMode"], rng: () => number): SynthPart {
  const bars: Bars = 2;
  const stepsAt = [0, 4, 6, 8, 12, 16, 20, 22, 24, 28];
  const moves = [-2, -1, 1, 2];
  let idx = Math.max(0, rows.findIndex((r) => r % 12 === root));
  const notes: RollNote[] = [];
  stepsAt.forEach((step, i) => {
    notes.push({ pitch: rows[idx] as number, step, length: i === stepsAt.length - 1 ? 4 : 2, velocity: 92 });
    idx = Math.min(rows.length - 1, Math.max(0, idx + (moves[pickIndex(rng, moves.length)] as number)));
  });
  return { patchId, volume: 70, mute: false, snapMode: snap, bars, notes };
}

export function buildStarter(input: StarterInput): Starter {
  const key = input.recordKey;
  const noKey = key === null;
  const scaleKey = key ?? NO_KEY;
  const snapMode: SynthPart["snapMode"] = noKey ? "chromatic" : "scale";

  // Lanes: the first entry of a kind wins its place, a greyed flag on any entry keeps it greyed.
  const kinds: string[] = [];
  const greyed = new Map<string, boolean>();
  for (const s of input.stems) {
    if (!greyed.has(s.kind)) kinds.push(s.kind);
    greyed.set(s.kind, (greyed.get(s.kind) ?? false) || s.greyed);
  }
  const live = kinds.filter((k) => greyed.get(k) !== true && k !== REFERENCE);
  // The Reference_Lane is always on the table unless the record lists it as greyed.
  const referenceLive = greyed.get(REFERENCE) !== true;
  const hasKind = (k: string): boolean => (k === REFERENCE ? referenceLive : live.includes(k));
  const take1Lead = ["voice", "band", REFERENCE].find(hasKind) ?? null;
  // song-shelf R7: a Take above 1 has a plan; Take 1 has none and runs the lines below as they were.
  const plan = takePlan(input, input.take ?? 1);
  const lead = plan === null ? take1Lead : plan.lead;

  const phraseOk = phraseUsable(input.phrase) && lead !== null;
  const phrase: ScenePhrase | null =
    phraseOk && lead !== null && input.phrase !== null
      ? { kind: lead, start: input.phrase.start, end: input.phrase.end }
      : null;

  const seed = hashSeed(
    "starter",
    key === null ? "none" : formatRecordKey(key),
    input.tempo,
    input.phrase === null ? -1 : input.phrase.start,
    input.phrase === null ? -1 : input.phrase.end,
    ...input.stems.flatMap((s) => [s.kind, s.greyed ? 1 : 0]),
  );
  const rng = mulberry32(seed);

  // Seeded choices, drawn in a fixed order.
  const useSampler = phrase !== null && seed % 2 === 1;
  const melodyBox = rng() < 0.5;
  const takeOnePicks = [0, 1, 2, 3].map(() => 1 + pickIndex(rng, 8));
  const padPicks = plan === null ? takeOnePicks : plan.padPicks;

  const rows = scaleRows(scaleKey);
  const bassRows = rows.filter((r) => r >= BASS_RANGE.min && r <= BASS_RANGE.max);
  const melodyRows = rows.filter((r) => r >= MELODY_RANGE.min && r <= MELODY_RANGE.max);
  const root = scaleKey.tonic;

  const bassId = plan !== null ? plan.bassId : useSampler ? PRESET_BASS_SAMPLER : PRESET_BASS_UPRIGHT;
  const melodyId = plan !== null ? plan.melodyId : melodyBox ? PRESET_MELODY_MUSIC_BOX : PRESET_MELODY_THEREMIN;
  const noteRng = plan === null ? rng : mulberry32(plan.noteSeed);
  const bass = bassPart(bassId, bassRows, root, snapMode, noteRng);
  const melody = melodyPart(melodyId, melodyRows, root, snapMode, noteRng);

  // Banks: from every live stem except the Reference_Lane, measured where the App knows the Lane.
  const measured = new Map((input.lanes ?? []).map((l) => [l.kind, l]));
  const bankLanes: StarterLane[] = live.map(
    (k) => measured.get(k) ?? { kind: k, greyed: false, lengthSeconds: null, rms: 0, slices: null },
  );
  const built = buildStarterBanks({ lanes: bankLanes, phrase: input.phrase });
  const banks: PadBank[] = built.banks.length > 0 ? [...built.banks] : [{ id: "b1", name: "Bank A", pads: Array.from({ length: 16 }, () => null) }];
  const sceneABank = built.sceneABank;
  const aFilled = Math.max(1, banks.find((b) => b.id === sceneABank)?.pads.filter((p) => p !== null).length ?? 1);
  const padSteps: PadStepRow = Array.from({ length: STEPS }, (_, i) =>
    phrase !== null && sceneABank !== null && i % 4 === 0 ? { bank: sceneABank, pad: ((padPicks[i / 4] as number) - 1) % aFilled } : null,
  );
  const noPads: PadStepRow = Array.from({ length: STEPS }, () => null);

  // Lane mutes. Greyed lanes are never written, so they stay greyed.
  const lanesFor = (unmuted: (k: string) => boolean): Record<string, LaneSceneState> => {
    const out: Record<string, LaneSceneState> = {};
    for (const k of live) out[k] = lane(!unmuted(k));
    if (referenceLive) out[REFERENCE] = lane(true);
    return out;
  };
  const intro = lanesFor((k) => k === (plan === null ? "voice" : lead));
  if (plan !== null && lead === REFERENCE && referenceLive) intro[REFERENCE] = lane(false);
  const verse = lanesFor((k) => k === "band");
  const chorus = lanesFor(() => true);
  const breakLanes: Record<string, LaneSceneState> = {};
  for (const k of live) breakLanes[k] = lane(true);
  if (referenceLive) breakLanes[REFERENCE] = lane(false, true);
  // Every Section must refer to a non-empty Scene (19.10). With no live stem and a greyed
  // reference there is nothing to unmute, so the greyed reference is held muted: it stays greyed and silent.
  if (Object.keys(breakLanes).length === 0) breakLanes[REFERENCE] = lane(true);

  const base = (i: number): Scene => emptyScene(STARTER_SCENE_NAMES[i] as string);
  const introScene: Scene = {
    ...base(0),
    lanes: intro,
    phrase,
    pattern: patternOf(plan === null ? INTRO_HITS : (INTRO_PATTERNS[plan.drumVariant[0]] ?? INTRO_HITS)),
    padSteps: phrase !== null ? padSteps : noPads,
  };
  const verseScene: Scene = {
    ...base(1),
    lanes: verse,
    phrase,
    pattern: patternOf(plan === null ? VERSE_HITS : (VERSE_PATTERNS[plan.drumVariant[1]] ?? VERSE_HITS)),
    parts: [bass],
  };
  const chorusScene: Scene = {
    ...base(2),
    lanes: chorus,
    phrase,
    pattern: patternOf(plan === null ? CHORUS_HITS : (CHORUS_PATTERNS[plan.drumVariant[2]] ?? CHORUS_HITS)),
    parts: [bass, melody].map((p) => ({ ...p, notes: p.notes.map((n) => ({ ...n })) })),
  };
  const breakScene: Scene = { ...base(3), lanes: breakLanes };

  let song: Song = [];
  const form = plan === null ? starterFormOf(input.recordStyle) : plan.form;
  for (const [sceneIndex, bars] of plan === null ? starterSections(form) : plan.sections) {
    const r = addSection(song, sceneIndex, bars);
    if (r.ok) song = r.song;
  }

  const chordPlan = starterChords(song, form);
  song = song.map((s, i) => ({ ...s, chords: chordPlan[i] }));
  if (plan !== null) for (const f of plan.fills) song = setSectionOverrides(song, f.section, { fill: f.seed });
  const patches = [bassId, melodyId].map(presetPatch);
  return { scenes: [introScene, verseScene, chorusScene, breakScene], song, patches, noKey, banks };
}
