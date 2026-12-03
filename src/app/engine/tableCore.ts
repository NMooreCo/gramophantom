// The séance table's engine core. It imports no audio library: Tone, the room, the stem loader, the
// voices, the drum kit and the slice renderer all arrive as `deps`, so a test can drive it with
// fakes. table.ts holds the one static `import "tone"` and wires the real parts in.
//
// Order of events (design, "Shared transport and sync"):
//   create()  loads and decodes stems (no AudioContext, nothing plays)
//   prime()   first pointer or key event, or the first play or pad: ensure the room context,
//             Tone.setContext(room, true) once, build the master gain, per-Track gains and the kit
//   play()    builds voices, then Transport.start(at) and every voice.start(at) share one time
// Nothing makes sound before play() or playPad() (requirement 3.9).

import { DEFAULT_SESSION_TEMPO, clampSessionTempo, lockFor } from "../audio/tempo.js";
import type { Lock } from "../audio/tempo.js";
import { emptyPattern } from "../audio/grid.js";
import type { Pattern } from "../audio/grid.js";
import { emptyPadStepRow } from "../audio/padStepRow.js";
import type { PadRef, PadStepRow } from "../audio/padStepRow.js";
import { resolvePadRef } from "../audio/padStepRow.js";
import type { FilledPad, PadBank, PadMode } from "../audio/padBank.js";
import { EMPTY_BOOK, hit as bookHit, padVoicePlan, release as bookRelease } from "../audio/padVoice.js";
import type { PadVoicePlan, VoiceBook } from "../audio/padVoice.js";
import type { Chord } from "../audio/chords.js";
import type { TransitionEffect } from "../audio/transitions.js";
import { loudestPeak, playRiser } from "./transitionNodes.js";
import type { TapeStage } from "./transitionNodes.js";
import { cutSlice, startPadVoice, voiceBuffer } from "./padVoices.js";
import type { PadVoiceHandle } from "./padVoices.js";
import { sliceSelection, validatePhrase } from "../audio/chop.js";
import type { Slice } from "../audio/chop.js";
import { loopBars, loopSeconds, nextBoundary } from "../audio/loop.js";
import { INITIAL_MIX, effectiveMix, isAudible } from "../lib/seance.js";
import type { Mix, Track, TrackStatus } from "../lib/seance.js";
import { RATE_CHANGE_LEAD } from "./stretcher.js";
import type { RenderSlicesInput, Voice } from "./stretcher.js";
import type { LoadStemsOptions, StemResult } from "./stems.js";
import { stretchOrBuffer } from "./voiceFallback.js";
import type { Patch } from "../audio/patchSchema.js";
import type { RecordKey } from "../audio/recordKey.js";
import type { NoteResult, SynthPart as LiveSynthPart, SynthPartDeps } from "./synthVoices.js";
import type { MasterChain } from "./masterChain.js";
import type { SynthPart as ScenePart } from "../audio/rollNotes.js";
import type { MixTrackId } from "../audio/deskModel.js";
import type { MixParams } from "../audio/mixParams.js";
import { createDeskGraph } from "./deskGraph.js";
import type { DeskGraph } from "./deskGraph.js";
import { createMeterClock } from "./meterClock.js";
import type { MeterClock, MeterSink } from "./meterClock.js";

/** Smallest start lead for play: the design's `max(0.1, longest stretcher latency)`. */
export const MIN_LEAD = 0.1;
/** Fade at each end of a pad, so a slice never clicks. */
export const PAD_FADE = 0.003;
/** Time constant for per-Track gain changes. */
export const GAIN_TIME_CONSTANT = 0.01;
/** Gap between stopping the old voice and starting its replacement at the same position. */
export const SWAP_LEAD = 0.02;
/** Wait after the last lock or tempo change before pads are re-rendered. */
export const RERENDER_DEBOUNCE_MS = 250;
/** The transport timer: loop restarts and the end-of-track check run on it. */
export const SCHEDULER_INTERVAL_MS = 50;
/** How far ahead of now a loop restart is scheduled, in seconds. */
export const LOOK_AHEAD = 0.2;
/** Time constant for the master volume. */
export const MASTER_TIME_CONSTANT = 0.01;

/** What playPad answers: it played, or why it did not. */
export type PadResult = { ok: true } | { ok: false; reason: "rendering" | "unavailable" | "empty" };
/** Bank voices still sounding are released within this time when the table stops (R27.5). */
export const STOP_RELEASE_S = 0.05;

// ---------------------------------------------------------------------------
// Dependencies

export interface TransportLike {
  bpm: { value: number };
  start(time?: number): unknown;
  stop(time?: number): unknown;
}

/** The slice of the Tone module the table uses. `typeof import("tone")` satisfies it. */
export interface ToneLike {
  setContext(context: AudioContext, disposeOld?: boolean): void;
  now(): number;
  getTransport(): TransportLike;
}

export interface RoomLike {
  /** Creates the context on the first call and resumes it on every call. Call inside a gesture. */
  ensure(): AudioContext;
  resumed?(): Promise<void>;
}

export interface TableDeps {
  tone: ToneLike;
  room: RoomLike;
  loadStems(tracks: readonly Track[], opts: LoadStemsOptions): Promise<StemResult[]>;
  createBufferVoice(ctx: AudioContext, buffer: AudioBuffer): Voice;
  /** Rejects (any error) when the stretch cannot start; the table then falls back to a BufferVoice. */
  createStretchVoice(ctx: AudioContext, channels: Float32Array[], rate: number): Promise<Voice>;
  /** Builds the drum kit and its Sequence. Called after setContext, never before. */
  createKit(
    destination: AudioNode,
    getPattern: (time?: number) => Pattern,
    onStep: (step: number) => void,
  ): { dispose(): void };
  renderSlices(ctx: AudioContext, input: RenderSlicesInput): Promise<AudioBuffer[]>;
  /**
   * Builds the Pad_Step_Row's Sequence. Optional: absent in tests that do not need it. Called after
   * setContext, never before. `firePad(ref, time)` takes a Pad_Ref and an audio-clock time.
   */
  createPadSequence?(
    getRow: (time?: number) => PadStepRow,
    firePad: (ref: PadRef, time: number) => void,
  ): { dispose(): void };
  rerenderDebounceMs?: number;
  /**
   * Builds the Scene synth Sequence. Optional. Called in prime() after setContext, like
   * createPadSequence. `getParts` is read on every step; noteOn/noteOff take the part index.
   */
  createSynthSequence?(
    getParts: (time?: number) => readonly ScenePart[],
    noteOn: (partIndex: number, pitch: number, velocity: number, time: number) => void,
    noteOff: (partIndex: number, pitch: number, time: number) => void,
    getChords?: (time?: number) => { chords: readonly Chord[] | null; key: RecordKey | null },
  ): { reset(): void; resetAt(time: number): void; dispose(): void };
  /** Builds one live synth part voice set. Optional: absent in tests that do not need synths. */
  createSynthPart?(ctx: AudioContext, destination: AudioNode, deps: SynthPartDeps): LiveSynthPart;
  /** Builds the master bus placed between the master gain and the volume stage. */
  createMasterChain?(ctx: AudioContext): MasterChain;
  /** the-program R20.3: the tape-stop stage in front of the master chain. Optional: absent in tests. */
  createTapeStage?(ctx: BaseAudioContext): TapeStage;
}

/** What setSynthPart stores for one live part. */
export interface LiveSynthPartConfig {
  patch: Patch | null;
  volume: number;
  mute: boolean;
}

export interface TableOptions {
  tracks: readonly Track[];
  sessionTempo?: number;
  pattern?: Pattern;
  signal?: AbortSignal;
}

// ---------------------------------------------------------------------------
// State

export interface TrackState {
  kind: string;
  label: string;
  status: TrackStatus;
  /** The user's lock request is in force. False after a stretch failure. */
  locked: boolean;
  /** The Folded_Tempo and rate while locked and the Track has a tempo map, else null. */
  lock: Lock | null;
  /** The stretch failed and this Track plays at its own speed ("Not locked"). */
  stretchFailed: boolean;
  /** Whether the mix lets this Track be heard. */
  audible: boolean;
}

export interface PhraseRequest {
  kind: string;
  start: number;
  end: number;
}

export type PhraseResult = "ok" | "too-short" | "invalid" | "no-track";

export interface TableState {
  playing: boolean;
  tempo: number;
  mix: Mix;
  tracks: readonly TrackState[];
  pattern: Pattern;
  /** The step last played by the grid, or null before play. */
  step: number | null;
  phrase: PhraseRequest | null;
  /** 8 pad buffers exist and can be played. */
  padsReady: boolean;
  /** Pads are being re-rendered; the previous buffers still play. */
  padsBusy: boolean;
  /** The transport loops the phrase, or the whole record in whole bars. */
  loop: boolean;
  /** 0 to 1. */
  masterVolume: number;
  /** The audio context could not start or was closed or left suspended. Null otherwise. */
  audioError: "could-not-start" | null;
}

/** Development-only pad probe: what the last pads played and how loud they were. */
export interface PadMeter {
  plays: number;
  lastIndex: number;
  lastBufferPeak: number;
  lastOutputPeak: number;
}

/** How long after a pad hit the analyser is read. */
export const PAD_METER_WINDOW_MS = 100;
const PAD_METER_POLL_MS = 10;

function peakOfBuffer(buffer: AudioBuffer): number {
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i] ?? 0);
      if (a > peak) peak = a;
    }
  }
  return peak;
}

export interface TableEngine {
  /** Development probe for the pads. Reads only; it changes no playback. */
  padMeter(): PadMeter;
  getState(): TableState;
  /** Calls `listener` after every state change. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /**
   * Calls `cb` with the audio-clock time of each Bar boundary (4 beats, 240 / tempo seconds from
   * the transport's last start: play, seek or loop restart) the scheduler tick reaches (the tick's
   * own look-ahead; no extra timer). Fires only while playing, with the loop on or off.
   * Returns an unsubscribe function.
   */
  onNextBoundary(cb: (atTime: number) => void): () => void;
  /** First pointer or key event: create and resume the context, bind Tone, build the kit. */
  prime(): void;
  play(): Promise<void>;
  stop(): void;
  /** Rounds and clamps to 60..180, then re-folds every locked Track. No restart. */
  setTempo(bpm: number): void;
  /** Resolves when the voice has been swapped (at once if the table is not playing). */
  lockTrack(kind: string): Promise<void>;
  unlockTrack(kind: string): Promise<void>;
  /** With `at` (audio-clock time) the lane gains start moving then instead of now. */
  setMix(mix: Mix, at?: number): void;
  /** Plays one pad now. Not ok with "rendering" while the pads are still being cut, else "unavailable". */
  playPad(index: number): PadResult;
  /** the-program R5: the Project's Pad_Banks, read by the Pad_Step_Row and the Pad_Keys. */
  setBanks(banks: readonly PadBank[]): void;
  /** guest-spirits R6, R8: how the engine finds a borrowed spirit's decoded audio. Null drops the source and its cuts. */
  setGuestSource(get: ((record: string, kind: string) => AudioBuffer | null) | null): void;
  /**
   * Starts the Pad a ref points at, now (R2.1, R2.9). "empty" for a missing bank or an empty Pad,
   * "rendering" while its slice is being cut for a locked lane. A hold or loop Pad sounds until padUp.
   */
  playPadRef(ref: PadRef): PadResult;
  /** Ends a hold or loop Pad started by playPadRef, with its release ramp. */
  padUp(ref: PadRef): void;
  /** Plays a Pad once as a one-shot with its settings (R4.7). */
  previewPad(pad: FilledPad): PadResult;
  /** Bank voices sounding now (for tests and the dev probe). */
  bankVoiceCount(): number;
  /**
   * the-program R14.5 to R14.7, R14.9: Lanes and Pad_Banks a Section silences from `at`, on top of the
   * Scene's mix. Kept apart from `state.mix`, so a Scene snapshot never takes them in.
   */
  setSectionMutes(mutes: { lanes: ReadonlySet<string>; banks: ReadonlySet<string> }, at?: number): void;
  /** the-program R17: the playing Section's Chords from `at` (null: none, parts play as written). */
  setChords(chords: readonly Chord[] | null, at?: number): void;
  /** song-form-polish R2.7: the audio-clock time the transport started, while it is playing; null when it is not. */
  startedAt(): number | null;
  /** the-program R20: a Riser or a Tape stop from the pure schedule; `origin` is the context time of song second 0. */
  playTransition(effect: TransitionEffect, origin: number): void;
  /** Seconds into the anchor lane's source: live while playing, else where it stopped (0 after the end). */
  position(): number;
  /** Moves the playhead. While playing, every lane restarts there at once. */
  seek(seconds: number): void;
  /** Loops the phrase when there is one, else the whole record rounded up to whole bars. */
  setLoop(on: boolean): void;
  /** 0 to 1, applied to everything the table plays. Changes ease in over about 50 ms. */
  setMasterVolume(volume: number): void;
  /** 0 to 1 for one lane, on top of its mute and solo state. */
  setLaneVolume(kind: string, volume: number): void;
  /** The playhead in beats of the session tempo, for the step grid. */
  beatPosition(): number;
  /**
   * Replaces the phrase, stops pads still sounding, and renders 8 new buffers. `null` clears. In Bar-locked mode
   * (song-timing R2) `at` is the Bar line the new phrase starts on: the loop restarts there, or on the next Bar line
   * when `at` has passed. Outside that mode `at` is ignored.
   */
  setPhrase(phrase: PhraseRequest | null, at?: number): Promise<PhraseResult>;
  /**
   * song-timing R2: while on, the loop restarts only on Bar lines, every loop lasts a whole number of Bars, and each
   * Bar line is reported once. The song player turns it on for "Play song"; any stop turns it off.
   */
  setBarLocked(on: boolean): void;
  /** song-timing R2.6: stops at audio time `at` (at once when it has passed) and rewinds to 0, as stop and seek(0). */
  stopAt(at: number): void;
  /** With `at` (audio-clock time) steps before `at` still read the old pattern. */
  setPattern(pattern: Pattern, at?: number): void;
  /**
   * Song player: the drums a Section plays instead of the Scene's pattern, from `at`. `null` goes back
   * to the Scene's pattern. "Drums off" is passed as an empty Pattern (no silent flag). It never
   * changes `state.pattern`.
   */
  setDrumsOverride(pattern: Pattern | null, at?: number): void;
  /**
   * Song player: Scene part indexes the Section silences from `at`, on top of each part's own mute.
   * They stop playing notes in the synth Sequence; an empty set silences nothing.
   */
  setPartMutes(mutes: ReadonlySet<number>, at?: number): void;
  /**
   * Replaces the Pad_Step_Row. Cells hold Pad_Refs into the banks given to setBanks. The Sequence
   * reads it on every step; a ref to an empty Pad or a missing bank plays nothing.
   */
  setPadSteps(row: PadStepRow, at?: number): void;
  /** The record's key, or null when unknown. Synth notes are tuned by its cents. */
  setRecordKey(key: RecordKey | null): void;
  /**
   * Maps Scene part i to live part String(i): patch = resolvePatch(patchId), volume = part.volume / 100,
   * mute = part.mute. Live parts String(n) for n >= parts.length are removed. The parts are also what
   * the synth Sequence plays. An empty list plays nothing.
   */
  setSynthParts(
    parts: readonly ScenePart[],
    resolvePatch: (patchId: string) => Patch | null,
    at?: number,
  ): void;
  /** Restarts the synth Sequence's step counter, at once or (with `at`) on the first step at/after it. */
  resetSynthSequence(at?: number): void;
  /** Creates, updates (patch, volume, mute) or removes (null) a live synth part. Needs no context until prime(). */
  setSynthPart(partId: string, config: LiveSynthPartConfig | null): void;
  /**
   * Starts a note on a part (time defaults to now). Never creates the context: call prime() from a
   * gesture first. Without a context, or with an unknown part, answers engine-unavailable.
   */
  playSynthNote(partId: string, note: number, velocity: number, time?: number): NoteResult;
  releaseSynthNote(partId: string, note: number, time?: number): void;
  releaseAllSynth(): void;
  /**
   * mixing-desk: applies the resolved Mix to the live desk. Needs no context before prime(): the last value is
   * applied when the graph is built. A value that is not the Default_Mix is an edit and activates the desk.
   */
  setDesk(params: MixParams): void;
  /** Meters one strip or the master. Works before prime(); the meter attaches when the desk exists. Returns the stop function. */
  watchDesk(id: MixTrackId | "master", sink: MeterSink): () => void;
  /** "Clear over" (R11.9): resets the held over mark of one meter. */
  clearOver(id: MixTrackId | "master"): void;
  /** Sticky for the visit: analysers may exist from now on. Called on the first edit or a non-default load. */
  activateDesk(): void;
  /** The desk's notice (a Room that could not be built), else null. Subscribers are told when it changes. */
  readonly deskNotice: string | null;
  /** The meter frame clock runs only while playing, shown and visible. A stop cancels the pending frame. */
  setMetersRunning(playing: boolean, shown: boolean, visible: boolean): void;
  /** Decoded stems by kind, for peaks and the phrase card. */
  getBuffers(): ReadonlyMap<string, AudioBuffer>;
  /** Resolves when every Track has settled (ready or unavailable). */
  whenLoaded(): Promise<void>;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Tone binding

/** The native context each Tone module was last bound to, so setContext runs once per context. */
const boundContexts = new WeakMap<object, AudioContext>();

/**
 * Tone builds one stray AudioContext when its module loads. `setContext(native, true)` makes Tone
 * use the room's context and disposes that stray one. Calling it again for the same context would
 * dispose the room itself, so a context that is already bound is skipped.
 */
function bindTone(tone: ToneLike, ctx: AudioContext): void {
  if (boundContexts.get(tone) === ctx) return;
  tone.setContext(ctx, true);
  boundContexts.set(tone, ctx);
}

// ---------------------------------------------------------------------------
// Core

type VoiceKind = "buffer" | "stretch";

interface Runtime {
  track: Track;
  status: TrackStatus;
  buffer: AudioBuffer | null;
  /** Mute and solo. */
  gain: GainNode | null;
  /** The lane's own volume, in series after `gain`. */
  vol: GainNode | null;
  volume: number;
  voice: Voice | null;
  voiceKind: VoiceKind | null;
  /** Source seconds per context second this Track currently plays at. */
  rate: number;
  locked: boolean;
  lock: Lock | null;
  stretchFailed: boolean;
  /** Serializes voice builds and swaps for this Track. */
  chain: Promise<void>;
}

interface PadSource {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

/** Silence threshold of the silent-render guard. */
const AUDIBLE_PEAK = 0.001;

/** Largest absolute sample of `buffer` between `start` and `end` seconds. */
function windowPeak(buffer: AudioBuffer, start: number, end: number): number {
  const from = Math.max(0, Math.floor(start * buffer.sampleRate));
  const to = Math.min(buffer.length, Math.ceil(end * buffer.sampleRate));
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = from; i < to; i++) {
      const v = Math.abs(data[i] ?? 0);
      if (v > peak) peak = v;
    }
  }
  return peak;
}

function channelsOf(buffer: AudioBuffer): Float32Array[] {
  const out: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) out.push(buffer.getChannelData(c));
  return out;
}

/** Slack when comparing a step's audio time with a change's start time. */
const AT_EPSILON = 1e-4;

/**
 * A value a Sequence reads by step time. `set(v, at)` takes effect for steps whose audio time is
 * `>= at - AT_EPSILON`; earlier steps (already scheduled in the look-ahead) still see the old value.
 * Without `at` the change is immediate. A later `set` replaces a pending one. A read without a
 * time sees the current value only.
 */
function timedValue<T>(initial: T): {
  set(value: T, at?: number): void;
  get(time?: number): T;
} {
  let current = initial;
  let pending: { at: number; value: T } | null = null;
  return {
    set(value, at) {
      if (at === undefined) {
        current = value;
        pending = null;
      } else {
        pending = { at, value };
      }
    },
    get(time) {
      if (pending !== null && time !== undefined && time >= pending.at - AT_EPSILON) {
        current = pending.value;
        pending = null;
      }
      return current;
    },
  };
}

export function createTableCore(deps: TableDeps, options: TableOptions): TableEngine {
  const { tone, room } = deps;
  const rts: Runtime[] = options.tracks.map((track) => ({
    track,
    status: "loading",
    buffer: null,
    gain: null,
    vol: null,
    volume: 1,
    voice: null,
    voiceKind: null,
    rate: 1,
    locked: false,
    lock: null,
    stretchFailed: false,
    chain: Promise.resolve(),
  }));
  const byKind = (kind: string): Runtime | undefined => rts.find((r) => r.track.kind === kind);

  let tempo = clampSessionTempo(options.sessionTempo ?? DEFAULT_SESSION_TEMPO);
  let mix: Mix = INITIAL_MIX;
  let pattern: Pattern = options.pattern ?? emptyPattern();
  let step: number | null = null;
  let playing = false;
  let playAt = 0;
  let playSeq = 0;
  let starting = false;
  let disposed = false;

  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  /** The master volume stage, between `master` and the destination. */
  let out: GainNode | null = null;
  let masterVolume = 1;
  let loop = false;
  /** Where the playhead rests when stopped: a seek, or where stop() was pressed; 0 after the end. */
  let stopPosition = 0;
  /** The context time and source offset the current pass started at. */
  let passStart = 0;
  let passOffset = 0;
  /** Loop boundaries are `loopStart + k * period`; this is the last one scheduled. */
  let lastBoundary = 0;
  /** The transport's last start, then each Bar boundary reported since (audio-clock time). */
  let barLast = 0;
  /** song-timing R2: Bar-locked mode, Bar lines since the pass began, and a restart owed to a late phrase change. */
  let barLocked = false;
  let barsInPass = 0;
  let restartOwed = false;
  /** The Bar line the current pass began on, so one Bar line never restarts twice. */
  let passBar = Number.NaN;
  /** A stop scheduled by stopAt, as audio time, or null. */
  let stopTime: number | null = null;
  let schedulerTimer: ReturnType<typeof setInterval> | null = null;
  let transport: TransportLike | null = null;
  let kit: { dispose(): void } | null = null;
  let padSeq: { dispose(): void } | null = null;
  let synthSeq: { reset(): void; resetAt(time: number): void; dispose(): void } | null = null;
  // What the Sequences read, by step time. `pattern` above is the latest value, for the state.
  const seqPattern = timedValue<Pattern>(pattern);
  const seqParts = timedValue<readonly ScenePart[]>([]);
  const seqDrumsOverride = timedValue<Pattern | null>(null);
  const seqPartMutes = timedValue<ReadonlySet<number>>(new Set());
  const seqPadRow = timedValue<PadStepRow>(emptyPadStepRow());
  let chain: MasterChain | null = null;
  let recordKey: RecordKey | null = null;
  let audioError: "could-not-start" | null = null;
  const synthConfigs = new Map<string, LiveSynthPartConfig>();
  const synthParts = new Map<string, LiveSynthPart>();
  let phraseSlice: { id: number; buffer: AudioBuffer } | null = null;

  let phrase: PhraseRequest | null = null;
  let phraseId = 0;
  let pads: AudioBuffer[] | null = null;
  let padsBusy = false;
  let rendering = false;
  let renderAgain = false;
  let renderTimer: ReturnType<typeof setTimeout> | null = null;
  const padSources = new Set<PadSource>();
  // ----- bank pads (the-program) -----
  let banks: readonly PadBank[] = [];
  let book: VoiceBook = EMPTY_BOOK;
  let voiceSeq = 0;
  const bankVoices = new Map<number, { handle: PadVoiceHandle; key: string; mode: PadMode }>();
  const padSliceCache = new Map<string, AudioBuffer>();
  /** guest-spirits R8: where a borrowed Pad finds its decoded spirit; null while absent or unavailable. */
  let guestSource: ((record: string, kind: string) => AudioBuffer | null) | null = null;
  const padSlicePending = new Set<string>();
  const PAD_CACHE_MAX = 256;
  let sectionLaneMutes: ReadonlySet<string> = new Set();
  const seqBankMutes = timedValue<ReadonlySet<string>>(new Set());
  const seqChords = timedValue<readonly Chord[] | null>(null);
  let tapeStage: TapeStage | null = null;
  // ----- mixing desk -----
  let desk: DeskGraph | null = null;
  let meterClock: MeterClock | null = null;
  let deskParams: MixParams | null = null;
  let deskActive = false;
  const deskWatches = new Map<string, MeterSink>();
  const deskStops = new Map<string, () => void>();
  const meterFlags = { playing: false, shown: false, visible: true };
  const meter: PadMeter = { plays: 0, lastIndex: -1, lastBufferPeak: 0, lastOutputPeak: 0 };
  let analyser: AnalyserNode | null = null;
  let meterTimer: ReturnType<typeof setInterval> | null = null;
  const retiring = new Set<{ voice: Voice; timer: ReturnType<typeof setTimeout> }>();

  const listeners = new Set<() => void>();
  const boundaryListeners = new Set<(atTime: number) => void>();
  const abort = new AbortController();
  options.signal?.addEventListener("abort", () => abort.abort(), { once: true });

  // ----- state -----

  function unavailableKinds(): string[] {
    return rts.filter((r) => r.status === "unavailable").map((r) => r.track.kind);
  }

  function audibleKind(kind: string): boolean {
    return isAudible(effectiveMix(mix, unavailableKinds()), kind);
  }

  function snapshot(): TableState {
    return {
      playing,
      tempo,
      mix,
      tracks: rts.map((r) => ({
        kind: r.track.kind,
        label: r.track.label,
        status: r.status,
        locked: r.locked,
        lock: r.locked ? r.lock : null,
        stretchFailed: r.stretchFailed,
        audible: audibleKind(r.track.kind),
      })),
      pattern,
      step,
      phrase,
      padsReady: pads !== null,
      padsBusy,
      loop,
      masterVolume,
      audioError,
    };
  }

  let state = snapshot();

  function emit(): void {
    state = snapshot();
    for (const l of [...listeners]) l();
  }

  // ----- priming -----

  function applyGains(immediate: boolean, at?: number): void {
    if (ctx === null) return;
    for (const r of rts) {
      if (r.gain === null) continue;
      const v = audibleKind(r.track.kind) && !sectionLaneMutes.has(r.track.kind) ? 1 : 0;
      if (immediate) r.gain.gain.value = v;
      else r.gain.gain.setTargetAtTime(v, Math.max(at ?? 0, ctx.currentTime), GAIN_TIME_CONSTANT);
    }
  }

  function prime(): AudioContext {
    const native = room.ensure();
    if (ctx !== null || disposed) return ctx ?? native;
    ctx = native;
    bindTone(tone, native); // before any Tone node: the kit is built below
    transport = tone.getTransport();
    transport.bpm.value = tempo;
    master = native.createGain();
    out = native.createGain();
    out.gain.value = masterVolume;
    // What `master` used to connect to: deskOut now takes its place as the join in front of it.
    let deskDest: AudioNode = out;
    if (deps.createMasterChain !== undefined) {
      chain = deps.createMasterChain(native);
      tapeStage = deps.createTapeStage?.(native) ?? null;
      if (tapeStage !== null) {
        deskDest = tapeStage.input;
        tapeStage.output.connect(chain.input);
      } else {
        deskDest = chain.input;
      }
      chain.output.connect(out);
    }
    out.connect(native.destination);
    // A tap for the pad meter: nothing is connected after it, so it changes no sound.
    if (typeof native.createAnalyser === "function") {
      analyser = native.createAnalyser();
      master.connect(analyser);
    }
    for (const r of rts) {
      r.gain = native.createGain();
      r.vol = native.createGain();
      r.vol.gain.value = r.volume;
      r.gain.connect(r.vol);
    }
    // The desk is built after the lane nodes, so the gain nodes keep their creation order.
    meterClock = createMeterClock({
      request: (cb) => requestAnimationFrame(cb),
      cancel: (id) => cancelAnimationFrame(id),
      now: () => performance.now(),
    });
    desk = createDeskGraph(native, deskDest, {
      meterClock,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      onNotice: () => emit(),
    });
    desk.sum.connect(master); // `master` is only the pad meter's tap: nothing is connected after it
    for (const r of rts) r.vol?.connect(desk.head(r.track.kind === "original" ? "original" : `lane:${r.track.kind}`));
    for (const [key, sink] of deskWatches) deskStops.set(key, desk.watch(key as MixTrackId | "master", sink));
    meterClock.setRunning(meterFlags.playing, meterFlags.shown, meterFlags.visible);
    if (deskParams !== null) desk.apply(deskParams);
    if (deskActive) desk.activate();
    applyGains(true);
    // The kit joins deskOut, so drums pass the desk, then the limiter and the master volume (`out`).
    kit = deps.createKit(
      desk.sum,
      (time) => {
        const base = seqPattern.get(time);
        return seqDrumsOverride.get(time) ?? base;
      },
      (s) => {
        step = s;
        emit();
      },
    );
    padSeq =
      deps.createPadSequence?.(
        (time) => seqPadRow.get(time),
        (ref, time) => startBankPadAt(ref, time),
      ) ?? null;
    synthSeq =
      deps.createSynthSequence?.(
        (time) => {
          const parts = seqParts.get(time);
          const mutes = seqPartMutes.get(time);
          return mutes.size === 0 ? parts : parts.map((p, i) => (mutes.has(i) && !p.mute ? { ...p, mute: true } : p));
        },
        (i, pitch, velocity, time) => {
          engine.playSynthNote(String(i), pitch, velocity, time);
        },
        (i, pitch, time) => engine.releaseSynthNote(String(i), pitch, time),
        (time) => ({ chords: seqChords.get(time), key: recordKey }),
      ) ?? null;
    for (const [id, cfg] of synthConfigs) buildSynthPart(id, cfg);
    return native;
  }

  // ----- synths -----

  /** Source 0 is the current phrase window of its lane (cached per phrase); 1..8 are the pads. */
  function synthSource(code: number): AudioBuffer | null {
    if (code >= 1 && code <= 8) return pads?.[code - 1] ?? null;
    if (code !== 0 || phrase === null || ctx === null || typeof ctx.createBuffer !== "function") return null;
    if (phraseSlice !== null && phraseSlice.id === phraseId) return phraseSlice.buffer;
    const src = byKind(phrase.kind)?.buffer;
    if (src === null || src === undefined) return null;
    const from = Math.max(0, Math.floor(phrase.start * src.sampleRate));
    const to = Math.min(src.length, Math.ceil(phrase.end * src.sampleRate));
    if (to <= from) return null;
    const slice = ctx.createBuffer(src.numberOfChannels, to - from, src.sampleRate);
    for (let c = 0; c < src.numberOfChannels; c++) slice.getChannelData(c).set(src.getChannelData(c).subarray(from, to));
    phraseSlice = { id: phraseId, buffer: slice };
    return slice;
  }

  function applySynthVolume(part: LiveSynthPart, cfg: LiveSynthPartConfig): void {
    part.setVolume(cfg.mute ? 0 : cfg.volume);
  }

  function buildSynthPart(id: string, cfg: LiveSynthPartConfig): void {
    if (ctx === null || master === null || deps.createSynthPart === undefined || synthParts.has(id)) return;
    // A Scene part (id "0", "1", …) is the strip `part:<i>`; a part made for anything else (an audition) is not mixed.
    const dest = desk === null ? master : /^\d+$/.test(id) ? desk.head(`part:${Number(id)}`) : desk.sum;
    const part = deps.createSynthPart(ctx, dest, {
      getPatch: () => synthConfigs.get(id)?.patch ?? null,
      key: () => recordKey,
      getSource: synthSource,
    });
    synthParts.set(id, part);
    applySynthVolume(part, cfg);
  }

  function releaseAllSynth(): void {
    if (ctx === null) return;
    for (const p of synthParts.values()) p.releaseAll(ctx.currentTime);
  }

  // ----- voices -----

  function desiredKind(r: Runtime): VoiceKind {
    return r.locked && r.lock !== null && !r.stretchFailed ? "stretch" : "buffer";
  }

  function retire(voice: Voice, at: number): void {
    voice.stop(at);
    const entry = {
      voice,
      timer: setTimeout(() => {
        retiring.delete(entry);
        voice.dispose();
      }, 250),
    };
    retiring.add(entry);
  }

  /** Makes the Track's voice the kind it should be. Playing Tracks swap at the voice position. */
  async function syncVoice(r: Runtime): Promise<void> {
    const c = ctx;
    const buffer = r.buffer;
    if (disposed || c === null || r.gain === null || r.status !== "ready" || buffer === null) return;
    const want = desiredKind(r);
    if (r.voice !== null && r.voiceKind === want) return;

    let voice: Voice;
    let kind: VoiceKind = want;
    if (want === "stretch" && r.lock !== null) {
      const built = await stretchOrBuffer(deps, c, buffer, r.lock.rate);
      voice = built.voice;
      kind = built.kind;
      if (built.stretchFailed) {
        r.stretchFailed = true;
        r.locked = false;
        r.lock = null;
      }
    } else {
      voice = deps.createBufferVoice(c, buffer);
    }
    if (disposed) {
      voice.dispose();
      return;
    }
    voice.connect(r.gain);

    const old = r.voice;
    r.voice = voice;
    r.voiceKind = kind;
    const oldRate = r.rate;
    r.rate = kind === "stretch" && r.lock !== null ? r.lock.rate : 1;

    if (playing) {
      const now = c.currentTime;
      if (old === null && now < playAt) {
        voice.start(playAt, 0);
      } else {
        const at = now + SWAP_LEAD;
        const position = old !== null ? old.position() : Math.max(0, now - playAt) * r.rate;
        const offset = position + (old !== null ? SWAP_LEAD * oldRate : SWAP_LEAD * r.rate);
        voice.start(at, offset);
        if (old !== null) retire(old, at);
      }
    } else if (old !== null) {
      old.dispose();
    }
    emit();
    if (desiredKind(r) !== kind) await syncVoice(r);
  }

  function queueSync(r: Runtime): Promise<void> {
    r.chain = r.chain.then(() => syncVoice(r)).catch(() => undefined);
    return r.chain;
  }

  // ----- loading -----

  const loaded = deps
    .loadStems(options.tracks, {
      signal: abort.signal,
      onSettled: (res) => {
        const r = byKind(res.kind);
        if (r === undefined || disposed) return;
        if (res.status === "ready") {
          r.status = "ready";
          r.buffer = res.buffer;
        } else {
          r.status = "unavailable";
        }
        applyGains(false);
        emit();
        if (res.status === "ready" && playing) void queueSync(r);
      },
    })
    .then(() => undefined)
    .catch(() => {
      for (const r of rts) if (r.status === "loading") r.status = "unavailable";
      emit();
    });

  // ----- pads -----

  function stopPads(): void {
    const c = ctx;
    for (const p of padSources) {
      padSources.delete(p);
      p.src.onended = null;
      try {
        if (c !== null) {
          p.gain.gain.setTargetAtTime(0, c.currentTime, PAD_FADE / 3);
          p.src.stop(c.currentTime + PAD_FADE * 2);
        } else {
          p.src.stop();
        }
      } catch {
        /* already stopped */
      }
    }
  }

  /** Keeps the largest absolute sample the analyser sees over the next 100 ms. */
  function watchOutput(): void {
    const a = analyser;
    if (a === null) return;
    if (meterTimer !== null) clearInterval(meterTimer);
    const data = new Float32Array(a.fftSize);
    const until = Date.now() + PAD_METER_WINDOW_MS;
    meter.lastOutputPeak = 0;
    const read = (): void => {
      a.getFloatTimeDomainData(data);
      for (let i = 0; i < data.length; i++) {
        const v = Math.abs(data[i] ?? 0);
        if (v > meter.lastOutputPeak) meter.lastOutputPeak = v;
      }
    };
    meterTimer = setInterval(() => {
      read();
      if (Date.now() >= until && meterTimer !== null) {
        clearInterval(meterTimer);
        meterTimer = null;
      }
    }, PAD_METER_POLL_MS);
  }

  /** Starts pad buffer `buf` at context time `t`, with the same fade and bookkeeping for every caller. */
  function soundPad(c: AudioContext, buf: AudioBuffer, index: number, t: number): void {
    if (disposed || master === null) return;
    const fade = Math.min(PAD_FADE, buf.duration / 2);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + fade);
    g.gain.setValueAtTime(1, t + buf.duration - fade);
    g.gain.linearRampToValueAtTime(0, t + buf.duration);
    g.connect(desk?.sum ?? master); // a Phrase_Selection pad belongs to no strip: it joins deskOut unmixed
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(g);
    const entry: PadSource = { src, gain: g };
    src.onended = () => {
      padSources.delete(entry);
      src.disconnect();
      g.disconnect();
    };
    padSources.add(entry);
    src.start(t);
    meter.plays += 1;
    meter.lastIndex = index;
    meter.lastBufferPeak = peakOfBuffer(buf);
    watchOutput();
  }

  /**
   * The Pad_Step_Row's variant of playPad: starts pad `index` (0..7) at the Sequence's audio-clock
   * `time`, inside the look-ahead. Silent without a Phrase_Selection or ready pads.
   */
  function startPad(index: number, time: number): void {
    const c = ctx;
    if (disposed || c === null || phrase === null) return;
    const buf = pads?.[index];
    if (buf === undefined) return;
    soundPad(c, buf, index, Math.max(time, c.currentTime));
  }
  // ----- bank pads -----

  function refKey(ref: PadRef): string {
    return `${ref.bank}:${ref.pad}`;
  }

  function remember(key: string, buf: AudioBuffer): void {
    padSliceCache.set(key, buf);
    while (padSliceCache.size > PAD_CACHE_MAX) {
      const first = padSliceCache.keys().next().value;
      if (first === undefined) break;
      padSliceCache.delete(first);
    }
  }

  /** The slice at the lane's current rate: cut at once at rate 1, rendered (async) on a locked lane. */
  function sliceBuffer(c: AudioContext, pad: FilledPad): AudioBuffer | "rendering" | null {
    if (pad.slice.record !== undefined) {
      // guest-spirits R6: a borrowed Pad cuts from the guest's own buffer, never retimed to the host lock.
      const src = guestSource?.(pad.slice.record, pad.slice.lane) ?? null;
      if (src === null || typeof c.createBuffer !== "function") return null;
      const gKey = `g:${pad.slice.record}|${pad.slice.lane}|${pad.slice.start}|${pad.slice.end}`;
      const cached = padSliceCache.get(gKey);
      if (cached !== undefined) return cached;
      const cut = cutSlice(c, src, pad.slice.start, pad.slice.end);
      remember(gKey, cut);
      return cut;
    }
    const r = byKind(pad.slice.lane);
    if (r === undefined || r.buffer === null || typeof c.createBuffer !== "function") return null;
    const rate = activeRate(r);
    const key = `${pad.slice.lane}|${pad.slice.start}|${pad.slice.end}|${rate}`;
    const hitBuf = padSliceCache.get(key);
    if (hitBuf !== undefined) return hitBuf;
    if (rate === 1) {
      const buf = cutSlice(c, r.buffer, pad.slice.start, pad.slice.end);
      remember(key, buf);
      return buf;
    }
    if (!padSlicePending.has(key)) {
      padSlicePending.add(key);
      const stem = r.buffer;
      void deps
        .renderSlices(c, {
          channels: channelsOf(stem),
          sampleRate: stem.sampleRate,
          slices: [{ index: 0, key: "A", start: pad.slice.start, end: pad.slice.end }],
          phraseStart: pad.slice.start,
          phraseEnd: pad.slice.end,
          rate,
        })
        .then((bufs) => {
          if (bufs[0] !== undefined) remember(key, bufs[0]);
        })
        .catch(() => {
          remember(key, cutSlice(c, stem, pad.slice.start, pad.slice.end));
        })
        .finally(() => padSlicePending.delete(key));
    }
    return "rendering";
  }

  function soundFilled(
    c: AudioContext,
    pad: FilledPad,
    at: number,
    key: string,
    plan: PadVoicePlan,
    bankId?: string,
  ): PadResult {
    if (disposed || master === null) return { ok: false, reason: "unavailable" };
    const slice = sliceBuffer(c, pad);
    if (slice === null) return { ok: false, reason: "unavailable" };
    if (slice === "rendering") return { ok: false, reason: "rendering" };
    const buf = voiceBuffer(c, slice, plan);
    const id = ++voiceSeq;
    const r = bookHit(book, { id, choke: plan.choke, startedAt: at });
    book = r.book;
    for (const rel of r.release) bankVoices.get(rel.id)?.handle.release(rel.at, rel.rampS);
    // stripOfEvent's rule: a borrowed slice is the guest's strip, else the bank's; a preview has no bank (unmixed).
    const padStrip: MixTrackId | null =
      pad.slice.record !== undefined ? `guest:${pad.slice.record}` : bankId !== undefined ? `bank:${bankId}` : null;
    const padDest = desk === null ? master : padStrip === null ? desk.sum : desk.head(padStrip);
    const handle = startPadVoice(c, padDest, buf, plan, at);
    bankVoices.set(id, { handle, key, mode: plan.mode });
    handle.onEnded(() => {
      bankVoices.delete(id);
      book = bookRelease(book, id);
    });
    meter.plays += 1;
    meter.lastIndex = Number(key.split(":")[1] ?? -1);
    meter.lastBufferPeak = peakOfBuffer(buf);
    watchOutput();
    return { ok: true };
  }

  /** A Pad_Step_Row hit: sequenced hits play the slice once (a one-shot), at the step's time. */
  function startBankPadAt(ref: PadRef, time: number): void {
    const c = ctx;
    if (disposed || c === null) return;
    if (seqBankMutes.get(time).has(ref.bank)) return;
    const pad = resolvePadRef(banks, ref);
    if (pad === null) return;
    const plan = { ...padVoicePlan(pad.slice, pad.settings), mode: "one-shot" as const, loop: null };
    soundFilled(c, pad, Math.max(time, c.currentTime), refKey(ref), plan, ref.bank);
  }

  function releaseBankVoices(rampS: number): void {
    const c = ctx;
    if (c === null) return;
    for (const v of bankVoices.values()) v.handle.release(c.currentTime, rampS);
    book = EMPTY_BOOK;
  }

  function playNow(c: AudioContext, start: () => PadResult): PadResult {
    const state = (c as { state?: string }).state;
    if (state !== undefined && state !== "running" && room.resumed !== undefined) {
      // A suspended context is resumed first, so the first hit is not lost.
      void room.resumed().then(start);
      return { ok: true };
    }
    return start();
  }

  function activeRate(r: Runtime): number {    return r.locked && r.lock !== null && !r.stretchFailed ? r.lock.rate : 1;
  }

  async function renderOnce(): Promise<void> {
    const c = ctx;
    const p = phrase;
    if (c === null || p === null) return;
    const r = byKind(p.kind);
    if (r === undefined || r.buffer === null) return;
    const id = phraseId;
    const slices: Slice[] = sliceSelection(p);
    const input = (rate: number): RenderSlicesInput => ({
      channels: channelsOf(r.buffer as AudioBuffer),
      sampleRate: (r.buffer as AudioBuffer).sampleRate,
      slices,
      phraseStart: p.start,
      phraseEnd: p.end,
      rate,
    });
    padsBusy = true;
    emit();
    let result: AudioBuffer[] | null = null;
    try {
      result = await deps.renderSlices(c, input(activeRate(r)));
    } catch {
      try {
        result = await deps.renderSlices(c, input(1)); // the stretch failed: pads at their own speed
      } catch {
        result = null;
      }
    }
    // Silent-render guard: a window with sound must not come back as all-silent slices.
    if (
      result !== null &&
      activeRate(r) !== 1 &&
      windowPeak(r.buffer as AudioBuffer, p.start, p.end) > AUDIBLE_PEAK &&
      result.every((b) => peakOfBuffer(b) <= AUDIBLE_PEAK)
    ) {
      try {
        result = await deps.renderSlices(c, input(1)); // the same path the catch above takes
      } catch {
        result = null;
      }
    }
    padsBusy = false;
    if (id === phraseId && !disposed && result !== null) pads = result;
    emit();
  }

  async function renderPads(): Promise<void> {
    if (rendering) {
      renderAgain = true;
      return;
    }
    rendering = true;
    try {
      do {
        renderAgain = false;
        await renderOnce();
      } while (renderAgain && !disposed);
    } finally {
      rendering = false;
    }
  }

  function scheduleRerender(): void {
    if (phrase === null || ctx === null) return;
    if (renderTimer !== null) clearTimeout(renderTimer);
    renderTimer = setTimeout(() => {
      renderTimer = null;
      if (!disposed) void renderPads();
    }, deps.rerenderDebounceMs ?? RERENDER_DEBOUNCE_MS);
  }

  function relevantToPhrase(r: Runtime): boolean {
    return phrase !== null && phrase.kind === r.track.kind;
  }

  // ----- transport -----

  const isReady = (r: Runtime): boolean => r.status === "ready" && r.buffer !== null;

  /** The first ready unlocked lane in lane order, else the first ready lane. */
  function anchorRuntime(): Runtime | null {
    return rts.find((r) => isReady(r) && !r.locked) ?? rts.find(isReady) ?? null;
  }

  /** Source seconds of the longest ready stem. */
  function longestReady(): number {
    return rts.reduce((m, r) => (isReady(r) ? Math.max(m, (r.buffer as AudioBuffer).duration) : m), 0);
  }

  function position(): number {
    const c = ctx;
    const a = anchorRuntime();
    if (!playing || c === null || a === null || a.voice === null) return stopPosition;
    const latency = (c as { outputLatency?: number }).outputLatency;
    const heard = a.voice.position() - (Number.isFinite(latency) ? (latency as number) : 0) * a.rate;
    return Math.min((a.buffer as AudioBuffer).duration, Math.max(0, heard));
  }

  /** Where the loop starts (source seconds) and how long it lasts (context seconds). */
  function loopGeometry(): { start: number; period: number } | null {
    if (phrase !== null && phrase.end > phrase.start) {
      const rate = byKind(phrase.kind)?.rate ?? 1;
      const period = (phrase.end - phrase.start) / (rate > 0 ? rate : 1);
      if (!barLocked) return { start: phrase.start, period };
      // Bar-locked: the nearest whole number of Bars, at least one, so a restart always lands on a Bar line.
      const bar = 240 / tempo;
      return { start: phrase.start, period: Math.max(1, Math.round(period / bar)) * bar };
    }
    let longest = 0;
    for (const r of rts) {
      if (isReady(r)) longest = Math.max(longest, (r.buffer as AudioBuffer).duration / (r.rate > 0 ? r.rate : 1));
    }
    if (longest <= 0) return null;
    return { start: 0, period: loopSeconds(loopBars(longest, tempo), tempo) };
  }

  /** Notes that a pass began at context time `at` from source second `offset`, and where loop boundaries fall. */
  function beginPass(at: number, offset: number): void {
    passStart = at;
    passOffset = offset;
    const g = loopGeometry();
    lastBoundary = at;
    barsInPass = 0;
    restartOwed = false;
    passBar = at;
    if (g === null) return;
    const rate = anchorRuntime()?.rate ?? 1;
    const rel = (offset - g.start) / (rate > 0 ? rate : 1);
    lastBoundary = rel < 0 ? at - rel : at - (rel % g.period);
    // Bar-locked: Bars already played into the loop, when the pass starts inside it.
    if (barLocked && rel > 0) barsInPass = Math.floor(rel / (240 / tempo) + 1e-9);
  }

  /** Starts every ready voice and the transport at the loop start on context time `at`, a Bar line. */
  function restartLoop(at: number, g: { start: number; period: number }): void {
    for (const r of rts) if (isReady(r)) r.voice?.start(at, g.start);
    transport?.stop(at);
    transport?.start(at);
    lastBoundary = at;
    passStart = at;
    passOffset = g.start;
    barsInPass = 0;
    restartOwed = false;
    passBar = at;
  }

  /**
   * song-timing R2: the Bar-locked tick. Each Bar line is reported once, at its own time. The listeners run first, so
   * a Scene change or a stop made on this Bar line is in place before the loop decides to restart on it.
   */
  function tickLocked(t: number): void {
    const bar = 240 / tempo;
    for (let n = 0; n < 64; n++) {
      if (!playing || stopTime !== null) return;
      const bb = nextBoundary(barLast, bar, t, LOOK_AHEAD);
      if (bb === null) return;
      barLast = bb;
      barsInPass += 1;
      for (const cb of [...boundaryListeners]) cb(bb);
      if (!playing || stopTime !== null || !loop || passBar === bb) continue;
      const g = loopGeometry();
      if (g !== null && (restartOwed || barsInPass >= Math.round(g.period / bar))) restartLoop(bb, g);
    }
  }

  function endOfPass(): number {
    let end = -Infinity;
    for (const r of rts) {
      if (isReady(r)) end = Math.max(end, passStart + ((r.buffer as AudioBuffer).duration - passOffset) / (r.rate > 0 ? r.rate : 1));
    }
    return end;
  }

  function tick(): void {
    const c = ctx;
    if (c === null || !playing || disposed) return;
    const t = c.currentTime;
    if (stopTime !== null && t >= stopTime) {
      finishStop();
      return;
    }
    if (barLocked) {
      tickLocked(t);
      if (playing && stopTime === null && !loop && t >= endOfPass()) halt(0);
      return;
    }
    const g = loop ? loopGeometry() : null;
    // Bar boundaries and loop restarts share this one tick. A restart at b is also Bar 0 of the
    // new pass, so a Bar boundary that falls at or after b is dropped in its favour.
    for (let n = 0; n < 64; n++) {
      const lb = g !== null ? nextBoundary(lastBoundary, g.period, t, LOOK_AHEAD) : null;
      const bb = nextBoundary(barLast, 240 / tempo, t, LOOK_AHEAD);
      if (g !== null && lb !== null && (bb === null || bb >= lb)) {
        for (const r of rts) if (isReady(r)) r.voice?.start(lb, g.start);
        transport?.stop(lb);
        transport?.start(lb);
        lastBoundary = lb;
        barLast = lb;
        passStart = lb;
        passOffset = g.start;
        for (const cb of [...boundaryListeners]) cb(lb);
      } else if (bb !== null) {
        barLast = bb;
        for (const cb of [...boundaryListeners]) cb(bb);
      } else {
        break;
      }
    }
    if (!loop && t >= endOfPass()) halt(0);
  }

  function startScheduler(): void {
    if (schedulerTimer !== null) clearInterval(schedulerTimer);
    schedulerTimer = setInterval(tick, SCHEDULER_INTERVAL_MS);
  }

  function stopScheduler(): void {
    if (schedulerTimer !== null) clearInterval(schedulerTimer);
    schedulerTimer = null;
  }

  /** The end of a stop made by stopAt: rest at 0 and release what still sounds, as stop() then seek(0). */
  function finishStop(): void {
    halt(0);
    releaseAllSynth();
    releaseBankVoices(STOP_RELEASE_S / 2);
  }

  /**
   * song-timing R2.3: a phrase change while Bar-locked restarts the loop on the Bar line `at` (or, with no `at`,
   * on the pass start when it is still ahead), and otherwise on the next Bar line. Never between Bar lines.
   */
  function reanchorPhrase(at: number | undefined): void {
    const c = ctx;
    if (!barLocked || !playing || !loop || c === null || stopTime !== null) return;
    const g = loopGeometry();
    if (g === null) return;
    const now = c.currentTime;
    const when = at ?? (now < passStart ? passStart : undefined);
    if (when !== undefined && when >= now && Math.abs(when - barLast) < 1e-9) restartLoop(when, g);
    else restartOwed = true;
  }

  /** Stops playback. `rest` is where the playhead rests; null keeps where it was. */
  function halt(rest: number | null): void {
    playSeq += 1; // cancels a play() still preparing its voices
    stopTime = null;
    barLocked = false;
    if (!playing) return;
    stopPosition = rest ?? position();
    playing = false;
    step = null;
    stopScheduler();
    transport?.stop();
    for (const r of rts) r.voice?.stop();
    meterFlags.playing = false;
    meterClock?.setRunning(false, meterFlags.shown, meterFlags.visible); // cancels the pending frame
    emit();
  }

  // ----- public -----

  async function setLocked(kind: string, locked: boolean): Promise<void> {
    const r = byKind(kind);
    if (r === undefined || disposed) return;
    if (locked) {
      r.stretchFailed = false;
      r.locked = true;
      r.lock = lockFor(r.track.tempoBpm, tempo); // null: no tempo map, locked at rate 1
    } else {
      r.locked = false;
      r.lock = null;
      r.stretchFailed = false;
    }
    emit();
    if (relevantToPhrase(r)) scheduleRerender();
    if (playing) {
      await queueSync(r);
    } else if (r.voice !== null && r.voiceKind !== desiredKind(r)) {
      // Not playing: drop the stale voice; play() builds the right one, so the worklet copy
      // is still made on the Track's first play.
      r.voice.dispose();
      r.voice = null;
      r.voiceKind = null;
    }
  }

  const engine: TableEngine = {
    getState: () => state,

    padMeter: () => ({ ...meter }),

    onNextBoundary(cb) {
      boundaryListeners.add(cb);
      return () => {
        boundaryListeners.delete(cb);
      };
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    prime() {
      if (disposed) return;
      try {
        prime();
      } catch {
        audioError = "could-not-start";
        emit();
      }
    },

    async play() {
      if (disposed || playing || starting) return;
      starting = true;
      const seq = ++playSeq;
      try {
        try {
          prime(); // synchronous: still inside the user's gesture
          await room.resumed?.();
        } catch {
          audioError = "could-not-start";
          emit();
          return;
        }
        const cs = (ctx as { state?: string } | null)?.state;
        if (cs === "closed" || cs === "suspended") {
          audioError = "could-not-start";
          emit();
          return;
        }
        if (audioError !== null) {
          audioError = null;
          emit();
        }
        await Promise.all(rts.map((r) => queueSync(r)));
        const latencies = await Promise.all(
          rts.map((r) => (r.voice?.latency ? r.voice.latency() : Promise.resolve(0))),
        );
        if (disposed || seq !== playSeq || transport === null) return;
        const lead = Math.max(MIN_LEAD, ...latencies);
        const at = tone.now() + lead;
        const longest = longestReady();
        let from = stopPosition > 0 && stopPosition < longest ? stopPosition : 0;
        // song-timing R2: Bar-locked, a pass starts at the loop start unless it rests inside the loop, so Bar 0 of
        // the song is Bar 0 of the loop.
        if (barLocked && loop && phrase !== null && !(from >= phrase.start && from < phrase.end)) from = phrase.start;
        transport.start(at);
        for (const r of rts) r.voice?.start(at, from);
        playAt = at;
        playing = true;
        beginPass(at, from);
        barLast = at;
        startScheduler();
        emit();
      } finally {
        starting = false;
      }
    },

    stop() {
      halt(null);
      releaseAllSynth();
      releaseBankVoices(STOP_RELEASE_S / 2);
    },

    setRecordKey(key) {
      recordKey = key;
    },

    setSynthPart(partId, config) {
      if (disposed) return;
      if (config === null) {
        synthConfigs.delete(partId);
        const p = synthParts.get(partId);
        if (p !== undefined) {
          p.dispose();
          synthParts.delete(partId);
        }
        return;
      }
      synthConfigs.set(partId, config);
      const p = synthParts.get(partId);
      if (p !== undefined) applySynthVolume(p, config);
      else buildSynthPart(partId, config);
    },

    setSynthParts(parts, resolvePatch, at) {
      if (disposed) return;
      // The notes played follow `at`; the live part configs (patch, volume, mute) change at once.
      seqParts.set(parts, at);
      parts.forEach((part, i) => {
        engine.setSynthPart(String(i), { patch: resolvePatch(part.patchId), volume: part.volume / 100, mute: part.mute });
      });
      for (const id of [...synthConfigs.keys()]) {
        if (/^\d+$/.test(id) && Number(id) >= parts.length) engine.setSynthPart(id, null);
      }
    },

    resetSynthSequence(at) {
      if (at === undefined) synthSeq?.reset();
      else synthSeq?.resetAt(at);
    },

    playSynthNote(partId, note, velocity, time) {
      const c = ctx;
      const part = synthParts.get(partId);
      if (disposed || c === null || part === undefined) return { ok: false, reason: "engine-unavailable" };
      if ((c as { state?: string }).state === "closed") {
        audioError = "could-not-start";
        emit();
        return { ok: false, reason: "engine-unavailable" };
      }
      try {
        return part.noteOn(note, velocity, time ?? c.currentTime);
      } catch {
        audioError = "could-not-start";
        emit();
        return { ok: false, reason: "engine-unavailable" };
      }
    },

    releaseSynthNote(partId, note, time) {
      const c = ctx;
      const part = synthParts.get(partId);
      if (c === null || part === undefined) return;
      part.noteOff(note, time ?? c.currentTime);
    },

    releaseAllSynth,

    position,

    seek(seconds) {
      if (disposed || !Number.isFinite(seconds)) return;
      const longest = longestReady();
      const to = Math.min(Math.max(0, seconds), longest > 0 ? longest : Math.max(0, seconds));
      const c = ctx;
      if (!playing || c === null || transport === null) {
        stopPosition = to;
        emit();
        return;
      }
      const at = c.currentTime + SWAP_LEAD;
      for (const r of rts) if (r.status === "ready") r.voice?.start(at, to);
      transport.stop(at);
      transport.start(at);
      beginPass(at, to);
      barLast = at;
      emit();
    },

    setLoop(on) {
      if (disposed) return;
      loop = on;
      if (playing && on && ctx !== null) {
        const raw = anchorRuntime()?.voice?.position() ?? passOffset;
        beginPass(ctx.currentTime, raw);
      }
      emit();
    },

    setMasterVolume(volume) {
      if (disposed || !Number.isFinite(volume)) return;
      masterVolume = Math.min(1, Math.max(0, volume));
      if (out !== null && ctx !== null) out.gain.setTargetAtTime(masterVolume, ctx.currentTime, MASTER_TIME_CONSTANT);
      emit();
    },

    setLaneVolume(kind, volume) {
      const r = byKind(kind);
      if (disposed || r === undefined || !Number.isFinite(volume)) return;
      r.volume = Math.min(1, Math.max(0, volume));
      if (r.vol !== null && ctx !== null) r.vol.gain.setTargetAtTime(r.volume, ctx.currentTime, GAIN_TIME_CONSTANT);
    },

    beatPosition() {
      const rate = anchorRuntime()?.rate ?? 1;
      return ((position() / (rate > 0 ? rate : 1)) * tempo) / 60;
    },

    setTempo(bpm) {
      if (disposed) return;
      const oldTempo = tempo;
      tempo = clampSessionTempo(bpm);
      if (playing && ctx !== null && tempo !== oldTempo) {
        // Re-anchor at the current bar: bars after this one use the new length.
        const oldBar = 240 / oldTempo;
        const whole = Math.floor((ctx.currentTime - barLast) / oldBar);
        if (whole > 0) barLast += whole * oldBar;
      }
      if (transport !== null) transport.bpm.value = tempo;
      const now = ctx?.currentTime ?? 0;
      for (const r of rts) {
        if (!r.locked) continue;
        r.lock = lockFor(r.track.tempoBpm, tempo);
        if (r.lock !== null && r.voiceKind === "stretch" && r.voice !== null) {
          r.rate = r.lock.rate;
          r.voice.setRate(r.lock.rate, now + RATE_CHANGE_LEAD); // no restart, no input position
        }
        if (relevantToPhrase(r)) scheduleRerender();
      }
      emit();
    },

    lockTrack: (kind) => setLocked(kind, true),
    unlockTrack: (kind) => setLocked(kind, false),

    // Lock changes and setPhrase stay immediate: they swap voices and re-render pads, which cannot
    // be timed. The ~250 ms pad re-render gap at a scene switch is a known risk (see the design).
    setMix(next, at) {
      if (disposed) return;
      mix = next;
      applyGains(false, at);
      emit();
    },

    setGuestSource(get) {
      guestSource = get;
      for (const k of [...padSliceCache.keys()]) if (k.startsWith("g:")) padSliceCache.delete(k);
    },

    setBanks(next) {
      banks = next;
    },

    playPadRef(ref) {
      if (disposed) return { ok: false, reason: "unavailable" };
      const pad = resolvePadRef(banks, ref);
      if (pad === null) return { ok: false, reason: "empty" };
      const c = prime();
      const plan = padVoicePlan(pad.slice, pad.settings);
      return playNow(c, () => soundFilled(c, pad, c.currentTime, refKey(ref), plan, ref.bank));
    },

    padUp(ref) {
      const c = ctx;
      if (c === null) return;
      const key = refKey(ref);
      for (const v of bankVoices.values()) {
        if (v.key === key && v.mode !== "one-shot") v.handle.release(c.currentTime);
      }
    },

    previewPad(pad) {
      if (disposed) return { ok: false, reason: "unavailable" };
      const c = prime();
      const plan = { ...padVoicePlan(pad.slice, pad.settings), mode: "one-shot" as const, loop: null };
      return playNow(c, () => soundFilled(c, pad, c.currentTime, "preview:0", plan));
    },

    bankVoiceCount: () => bankVoices.size,

    startedAt: () => (playing ? playAt : null),

    playTransition(effect, origin) {
      const c = ctx;
      if (disposed || c === null || master === null) return;
      if (effect.kind === "riser") {
        const bufs = rts.flatMap((r) => (r.buffer === null || r.track.kind === "original" ? [] : [r.buffer]));
        const band = effect.band === null ? null : (rts.find((r) => r.track.kind === effect.band?.lane)?.buffer ?? null);
        playRiser(c, desk?.sum ?? master, effect, origin, loudestPeak(bufs), band);
      } else if (effect.kind === "tape-stop") {
        tapeStage?.schedule(effect, origin);
      }
    },

    setChords(chords, at) {
      if (disposed) return;
      seqChords.set(chords, at);
    },

    setSectionMutes(mutes, at) {
      if (disposed) return;
      sectionLaneMutes = new Set(mutes.lanes);
      seqBankMutes.set(new Set(mutes.banks), at);
      applyGains(false, at);
    },

    playPad(index) {
      if (disposed) return { ok: false, reason: "unavailable" };
      const c = prime();
      const buf = pads?.[index];
      if (buf === undefined || master === null) {
        const cutting = padsBusy || (phrase !== null && pads === null);
        return { ok: false, reason: cutting ? "rendering" : "unavailable" };
      }
      const sound = (): void => soundPad(c, buf, index, c.currentTime);
      const state = (c as { state?: string }).state;
      if (state !== undefined && state !== "running" && room.resumed !== undefined) {
        // A suspended context is resumed first, so the first pad's start is not lost.
        void room.resumed().then(sound);
      } else {
        sound();
      }
      return { ok: true };
    },
    setBarLocked(on) {
      if (disposed || barLocked === on) return;
      barLocked = on;
      if (!on) {
        restartOwed = false;
        lastBoundary = passStart; // back on the free loop grid, counted from this pass
      } else if (playing) {
        restartOwed = true; // turned on mid-pass: back on the Bar grid at the next Bar line
      }
    },

    stopAt(at) {
      const c = ctx;
      if (disposed || !playing || c === null) return;
      if (!Number.isFinite(at) || at <= c.currentTime) {
        finishStop();
        return;
      }
      stopTime = at;
      for (const r of rts) r.voice?.stop(at);
      transport?.stop(at);
    },

    async setPhrase(next, at) {
      if (disposed) return "invalid";
      if (next === null) {
        phraseId += 1;
        phrase = null;
        pads = null;
        stopPads();
        reanchorPhrase(at);
        emit();
        return "ok";
      }
      const r = byKind(next.kind);
      if (r === undefined || r.buffer === null) return "no-track";
      const verdict = validatePhrase(next);
      if (!verdict.ok) return verdict.reason;
      prime();
      phraseId += 1;
      phrase = { kind: next.kind, start: next.start, end: next.end };
      pads = null;
      stopPads(); // requirement 6.10: old pad sources do not outlive their phrase
      reanchorPhrase(at);
      emit();
      if (renderTimer !== null) {
        clearTimeout(renderTimer);
        renderTimer = null;
      }
      await renderPads();
      // A second setPhrase may be rendering; wait until the loop drains.
      while (rendering && !disposed) await new Promise<void>((resolve) => setTimeout(resolve, 0));
      return "ok";
    },

    setDrumsOverride(next, at) {
      if (disposed) return;
      seqDrumsOverride.set(next, at);
    },

    setPartMutes(mutes, at) {
      if (disposed) return;
      seqPartMutes.set(mutes, at);
    },

    setPattern(next, at) {
      if (disposed) return;
      pattern = next;
      seqPattern.set(next, at);
      emit();
    },

    setPadSteps(row, at) {
      if (disposed) return;
      seqPadRow.set(row, at);
    },

    setDesk(params) {
      if (disposed) return;
      deskParams = params;
      // Anything but the Default_Mix is an edit (or a non-default load): analysers may exist from now on.
      if (params.master !== 1 || params.room !== "off" || params.strips.some((s) => !s.neutral)) deskActive = true;
      if (desk === null) return; // applied by prime()
      desk.apply(params);
      if (deskActive) desk.activate();
    },

    watchDesk(id, sink) {
      const key: string = id;
      deskStops.get(key)?.();
      deskStops.delete(key);
      deskWatches.set(key, sink);
      if (desk !== null && !disposed) deskStops.set(key, desk.watch(id, sink));
      return () => {
        if (deskWatches.get(key) !== sink) return;
        deskWatches.delete(key);
        deskStops.get(key)?.();
        deskStops.delete(key);
      };
    },

    clearOver(id) {
      if (disposed) return;
      desk?.clearOver(id);
    },

    activateDesk() {
      if (disposed) return;
      deskActive = true;
      desk?.activate();
    },

    get deskNotice() {
      return desk?.notice ?? null;
    },

    setMetersRunning(playing, shown, visible) {
      meterFlags.playing = playing;
      meterFlags.shown = shown;
      meterFlags.visible = visible;
      if (!disposed) meterClock?.setRunning(playing, shown, visible);
    },

    getBuffers() {
      const m = new Map<string, AudioBuffer>();
      for (const r of rts) if (r.buffer !== null) m.set(r.track.kind, r.buffer);
      return m;
    },

    whenLoaded: () => loaded,

    dispose() {
      if (disposed) return;
      engine.stop();
      disposed = true;
      abort.abort();
      if (renderTimer !== null) clearTimeout(renderTimer);
      stopPads();
      if (meterTimer !== null) clearInterval(meterTimer);
      meterTimer = null;
      for (const e of retiring) {
        clearTimeout(e.timer);
        e.voice.dispose();
      }
      retiring.clear();
      for (const r of rts) {
        r.voice?.dispose();
        r.voice = null;
        r.gain?.disconnect();
        r.vol?.disconnect();
      }
      meterClock?.dispose();
      meterClock = null;
      desk?.dispose();
      desk = null;
      deskStops.clear();
      deskWatches.clear();
      master?.disconnect();
      out?.disconnect();
      for (const p of synthParts.values()) p.dispose();
      synthParts.clear();
      synthConfigs.clear();
      chain?.dispose();
      chain = null;
      kit?.dispose();
      kit = null;
      padSeq?.dispose();
      padSeq = null;
      synthSeq?.dispose();
      synthSeq = null;
      listeners.clear();
      boundaryListeners.clear();
    },
  };

  return engine;
}
