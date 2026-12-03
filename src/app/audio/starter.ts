// The starter arrangement: four Scenes and a 6-Section Song built from one record.
// Pure: no I/O, no DOM, no clock, no Math.random. Every choice comes from a seeded PRNG.
import type { Patch } from "./patchSchema.js";
import type { PhraseSelection } from "./chop.js";
import { hashSeed, mulberry32 } from "./prng.js";
import type { RecordKey } from "./recordKey.js";
import { FORM_SCENE_NAMES, MELODY_RANGE, emptyScene } from "./sceneModel.js";
import type { LaneSceneState, Scene, ScenePhrase } from "./sceneModel.js";
import { addSection } from "./songTimeline.js";
import type { Song } from "./songTimeline.js";
import { buildStarterBanks } from "./starterBanks.js";
import type { StarterLane } from "./starterBanks.js";
import type { PadBank } from "./padBank.js";
import { DEFAULT_MIX } from "./deskModel.js";
import type { DeskMix } from "./deskModel.js";
import type { BeatEnergies } from "./loudness.js";
import { allPassages, chooseBeatLane, fold as foldTempo, MAX_PASSAGE_BPM, MIN_PASSAGE_BPM } from "./passages.js";
import type { BeatLane, Passage } from "./passages.js";
import { TAKE_SPREAD, assignRoles, buildCandidates, qualifyingByRole } from "./starterRoles.js";
import type { RoleCandidate } from "./starterRoles.js";
import { chooseSessionTempo, isWithinTempo, planTempo } from "./starterTempo.js";
import { planForm } from "./starterForm.js";
import type { PassageLength, Role } from "./starterForm.js";
import { STARTER_DRUMS_LEVEL, lightKitPattern, lightKitVariant, starterMix } from "./starterKit.js";
import { emptyPattern } from "./grid.js";

export { STARTER_DRUMS_LEVEL };

/** A stem kind as the table names its Lane: "voice", "band", "original" (the Reference_Lane) or "instrument-<name>". */
export type StarterStemKind = string;
/** What the App knows about one decoded Lane when the Starter is built. */
export interface StarterLaneInput {
  kind: string;
  greyed: boolean;
  /** This Lane's Beat_Map in seconds, when known. */
  beats?: readonly number[];
  /** Length of the decoded Lane in seconds, or null while unknown. */
  durationSeconds: number | null;
  /** Loudness_Profile energies for this Lane (one per beat interval), when measured. */
  energies?: BeatEnergies;
  /** Transient slices over the stretch, or null while the buffer is undecoded (pad banks only). */
  slices: readonly { start: number; end: number }[] | null;
  /** RMS level over the Lane (pad banks only); absent counts as 0. */
  rms?: number;
}

export interface StarterInput {
  /** Kept for schema compatibility; the new planner writes no notes. */
  recordKey: RecordKey | null;
  /** 60..180: the Fallback_Starter's input tempo. */
  tempo: number;
  /** Used only for the pad banks; never for Passage choice. */
  phrase: PhraseSelection | null;
  stems: readonly { kind: StarterStemKind; greyed: boolean; tempoBpm?: number }[];
  lanes?: readonly StarterLaneInput[];
  /** The record's crate key (blues, dance-band, ...). */
  recordStyle?: string;
  /** The Take_Number. Absent, 1 or invalid is Take 1. */
  take?: number;
  /** The record's id, one part of the Take_Seed. Absent hashes as "none". */
  recordId?: string;
}

export interface Starter {
  scenes: readonly Scene[]; // 4: Intro, Verse, Chorus, Break (slots A to D)
  song: Song; // 6 Sections
  patches: readonly Patch[]; // always [] at runtime: the Starter writes no synth patch (R4.2)
  /** Banks from the record's own Lanes (always at least one). */
  banks: readonly PadBank[];
  /** The Session_Tempo this Starter was built at. */
  tempo: number;
  /** Carries the drums strip at STARTER_DRUMS_LEVEL or less (none set by a Fallback_Starter). */
  mix: DeskMix;
  /** True when built by the Fallback_Starter path. */
  fallback: boolean;
}

/** The only source of randomness in the Starter: record id, Take_Number and the Beat_Lane's beat count. */
export function takeSeed(recordId: string | undefined, take: number, beatLaneBeatCount: number): number {
  return hashSeed("starter", recordId ?? "none", take, beatLaneBeatCount);
}

/** The starters' Scene names: the fixed form names, one list (song-timing R2.9). */
export const STARTER_SCENE_NAMES = FORM_SCENE_NAMES;
/** [sceneIndex, bars] for the 6 Sections of the verse-chorus starter (20 Bars). */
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

const REFERENCE = "original";
const ROLES: readonly Role[] = ["intro", "verse", "chorus", "break"];
const SCENE_OF: Readonly<Record<Role, number>> = { intro: 0, verse: 1, chorus: 2, break: 3 };

function takeOf(input: StarterInput): number {
  const t = input.take;
  return typeof t === "number" && Number.isInteger(t) && t >= 1 ? t : 1;
}

interface LiveLanes {
  live: string[];
  referenceLive: boolean;
}

/** The first entry of a kind wins its place; a greyed flag on any entry keeps it greyed. */
function resolveLanes(input: StarterInput): LiveLanes {
  const kinds: string[] = [];
  const greyed = new Map<string, boolean>();
  for (const s of input.stems) {
    if (!greyed.has(s.kind)) kinds.push(s.kind);
    greyed.set(s.kind, (greyed.get(s.kind) ?? false) || s.greyed);
  }
  return {
    live: kinds.filter((k) => greyed.get(k) !== true && k !== REFERENCE),
    // The Reference_Lane is always on the table unless the record lists it as greyed.
    referenceLive: greyed.get(REFERENCE) !== true,
  };
}

function banksOf(input: StarterInput, live: readonly string[]): PadBank[] {
  const measured = new Map((input.lanes ?? []).map((l) => [l.kind, l]));
  const bankLanes: StarterLane[] = live.map((k) => {
    const m = measured.get(k);
    return { kind: k, greyed: false, lengthSeconds: m?.durationSeconds ?? null, rms: m?.rms ?? 0, slices: m?.slices ?? null };
  });
  const built = buildStarterBanks({ lanes: bankLanes, phrase: input.phrase });
  return built.banks.length > 0 ? [...built.banks] : [{ id: "b1", name: "Bank A", pads: Array.from({ length: 16 }, () => null) }];
}

/** Lane states for one Scene. Greyed lanes are never written, so they stay greyed. */
function sceneLanes(
  lanes: LiveLanes,
  muted: (kind: string) => boolean,
  locked: boolean,
): Record<string, LaneSceneState> {
  const out: Record<string, LaneSceneState> = {};
  const anySound = lanes.live.some((k) => !muted(k));
  for (const k of lanes.live) out[k] = { mute: anySound ? muted(k) : false, solo: false, locked };
  if (lanes.referenceLive) out[REFERENCE] = { mute: true, solo: false, locked };
  // Every Section must refer to a non-empty Scene: hold a greyed reference muted.
  if (Object.keys(out).length === 0) out[REFERENCE] = { mute: true, solo: false, locked };
  return out;
}

interface Composition {
  kind: string | null;
  passages: Readonly<Record<Role, Passage>>;
  tempo: number;
  mustStretch: Readonly<Record<Role, boolean>>;
  sections: readonly (readonly [Role, number])[];
  kit: number | null;
  mix: DeskMix;
  fallback: boolean;
}

function compose(input: StarterInput, lanes: LiveLanes, c: Composition): Starter {
  const muteFor = (role: Role) => (k: string): boolean => (role === "intro" || role === "break") && k === "voice";
  const scenes: Scene[] = ROLES.map((role, i) => {
    const p = c.passages[role];
    const phrase: ScenePhrase | null = c.kind === null ? null : { kind: c.kind, start: p.start, end: p.end };
    return {
      ...emptyScene(STARTER_SCENE_NAMES[i] as string),
      lanes: sceneLanes(lanes, muteFor(role), c.mustStretch[role]),
      phrase,
      pattern: c.kit === null ? emptyPattern() : lightKitPattern(role, c.kit),
    };
  });
  let song: Song = [];
  for (const [role, bars] of c.sections) {
    const r = addSection(song, SCENE_OF[role], bars);
    if (r.ok) song = r.song;
  }
  return { scenes, song, patches: [], banks: banksOf(input, lanes.live), tempo: c.tempo, mix: c.mix, fallback: c.fallback };
}

const clampBpm = (v: number): number => Math.min(MAX_PASSAGE_BPM, Math.max(MIN_PASSAGE_BPM, Math.round(v)));

/** Median of the stems' tempoBpm (folded, rounded), else the input tempo (Requirements 8.2, 8.3, 8.8). */
function fallbackTempo(input: StarterInput): number {
  const bpms = input.stems
    .map((s) => s.tempoBpm)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (bpms.length === 0) return clampBpm(Number.isFinite(input.tempo) ? input.tempo : MIN_PASSAGE_BPM);
  const mid = bpms.length >> 1;
  const median = bpms.length % 2 === 1 ? (bpms[mid] as number) : ((bpms[mid - 1] as number) + (bpms[mid] as number)) / 2;
  return clampBpm(foldTempo(median));
}

/** Preferred length and start offset in whole beats for each Role. */
const FALLBACK_PLAN: Readonly<Record<Role, { beats: number; offset: number }>> = {
  intro: { beats: 16, offset: 0 },
  verse: { beats: 32, offset: 16 },
  chorus: { beats: 32, offset: 48 },
  break: { beats: 16, offset: 32 },
};

/** Used when no Lane has a usable Beat_Map or no Passage fits: whole-beat Passages at one tempo, no drums (Requirement 8). */
export function buildFallbackStarter(input: StarterInput): Starter {
  const lanes = resolveLanes(input);
  const tempo = fallbackTempo(input);
  const beat = 60 / tempo;
  const kind = lanes.live.includes("band")
    ? "band"
    : (lanes.live[0] ?? (lanes.referenceLive ? REFERENCE : null));
  const known = (input.lanes ?? []).filter(
    (l) => !l.greyed && l.durationSeconds !== null && Number.isFinite(l.durationSeconds) && l.durationSeconds > 0,
  );
  const own = known.find((l) => l.kind === kind);
  const duration = own?.durationSeconds ?? (known.length > 0 ? Math.max(...known.map((l) => l.durationSeconds as number)) : null);
  // Whole beats that fit, floored to whole bars (4 beats) so every Section is a whole multiple.
  const avail = duration === null ? Infinity : Math.floor(Math.floor(duration / beat + 1e-9) / 4) * 4;
  const build = (role: Role): Passage => {
    const plan = FALLBACK_PLAN[role];
    const beats = Math.max(4, Math.min(plan.beats, avail));
    const maxStart = Number.isFinite(avail) ? Math.max(0, Math.floor((avail - beats) / 4) * 4) : plan.offset;
    const startBeat = Math.min(plan.offset, maxStart);
    const endBeat = startBeat + beats;
    return {
      startBeat,
      endBeat,
      start: startBeat * beat,
      end: endBeat * beat,
      lengthBars: (beats / 4) as Passage["lengthBars"],
    };
  };
  const passages = { intro: build("intro"), verse: build("verse"), chorus: build("chorus"), break: build("break") };
  const none = { intro: false, verse: false, chorus: false, break: false };
  const plan = planForm(
    {
      intro: passages.intro.lengthBars,
      verse: passages.verse.lengthBars,
      chorus: passages.chorus.lengthBars,
      break: passages.break.lengthBars,
    },
    false,
  );
  return compose(input, lanes, {
    kind,
    passages,
    tempo,
    mustStretch: none,
    sections: plan.sections,
    kit: null,
    mix: DEFAULT_MIX,
    fallback: true,
  });
}

export function buildStarter(input: StarterInput): Starter {
  const lanes = resolveLanes(input);
  const take = takeOf(input);
  const measured = (input.lanes ?? []).filter(
    (l) => !l.greyed && (l.kind === REFERENCE ? lanes.referenceLive : lanes.live.includes(l.kind)),
  );
  const beatLanes: BeatLane[] = [];
  for (const l of measured) {
    if (l.beats !== undefined && l.durationSeconds !== null) {
      beatLanes.push({ kind: l.kind, beats: l.beats, durationSeconds: l.durationSeconds });
    }
  }
  const beatLane = chooseBeatLane(beatLanes);
  if (beatLane === null) return buildFallbackStarter(input);
  const blues = input.recordStyle === "blues";
  const passages = allPassages(beatLane, blues);
  if (passages.length === 0) return buildFallbackStarter(input);

  const energyOf = (kind: string): BeatEnergies | undefined => measured.find((l) => l.kind === kind)?.energies;
  const voice = energyOf("voice");
  const band = energyOf("band");
  const instruments: BeatEnergies[] = [];
  for (const l of measured) if (l.kind.startsWith("instrument-") && l.energies !== undefined) instruments.push(l.energies);
  const unfiltered: RoleCandidate[] = buildCandidates(passages, { voice, band, instruments });
  // R3.2, R3.4: the Session_Tempo is chosen first; only then is each candidate marked withinTempo.
  const sessionTempo = chooseSessionTempo(beatLane, qualifyingByRole(unfiltered, voice !== undefined));
  const candidates: RoleCandidate[] = unfiltered.map((c) => ({
    ...c,
    withinTempo: isWithinTempo(beatLane, c.passage, sessionTempo),
  }));

  const seed = takeSeed(input.recordId, take, beatLane.beats.length);
  const rng = mulberry32(seed);
  let chosen: Readonly<Record<Role, Passage>>;
  if (take === 1) {
    chosen = assignRoles(candidates, voice !== undefined, rng);
  } else {
    // Take 1's pure best assignment is computed first (its own seed) and avoided per Role.
    const first = assignRoles(
      candidates,
      voice !== undefined,
      mulberry32(takeSeed(input.recordId, 1, beatLane.beats.length)),
    );
    chosen = assignRoles(candidates, voice !== undefined, rng, { avoid: first, spread: TAKE_SPREAD });
  }
  const all = candidates.map((c) => c.passage);
  const plan = planTempo(beatLane, chosen, { intro: all, verse: all, chorus: all, break: all }, sessionTempo);
  const lengths = {} as Record<Role, PassageLength>;
  for (const r of ROLES) lengths[r] = plan.passages[r].lengthBars;
  const form = planForm(lengths, blues);

  return compose(input, lanes, {
    kind: beatLane.kind,
    passages: plan.passages,
    tempo: plan.sessionTempo,
    mustStretch: plan.mustStretch,
    sections: form.sections,
    kit: lightKitVariant(take, seed),
    mix: starterMix(),
    fallback: false,
  });
}
