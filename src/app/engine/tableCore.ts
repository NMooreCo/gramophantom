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
import { sliceSelection, validatePhrase } from "../audio/chop.js";
import type { Slice } from "../audio/chop.js";
import { loopBars, loopSeconds, nextBoundary } from "../audio/loop.js";
import { INITIAL_MIX, effectiveMix, isAudible } from "../lib/seance.js";
import type { Mix, Track, TrackStatus } from "../lib/seance.js";
import { RATE_CHANGE_LEAD } from "./stretcher.js";
import type { RenderSlicesInput, Voice } from "./stretcher.js";
import type { LoadStemsOptions, StemResult } from "./stems.js";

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
export type PadResult = { ok: true } | { ok: false; reason: "rendering" | "unavailable" };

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
    getPattern: () => Pattern,
    onStep: (step: number) => void,
  ): { dispose(): void };
  renderSlices(ctx: AudioContext, input: RenderSlicesInput): Promise<AudioBuffer[]>;
  rerenderDebounceMs?: number;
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
  /** First pointer or key event: create and resume the context, bind Tone, build the kit. */
  prime(): void;
  play(): Promise<void>;
  stop(): void;
  /** Rounds and clamps to 60..180, then re-folds every locked Track. No restart. */
  setTempo(bpm: number): void;
  /** Resolves when the voice has been swapped (at once if the table is not playing). */
  lockTrack(kind: string): Promise<void>;
  unlockTrack(kind: string): Promise<void>;
  setMix(mix: Mix): void;
  /** Plays one pad now. Not ok with "rendering" while the pads are still being cut, else "unavailable". */
  playPad(index: number): PadResult;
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
  /** Replaces the phrase, stops pads still sounding, and renders 8 new buffers. `null` clears. */
  setPhrase(phrase: PhraseRequest | null): Promise<PhraseResult>;
  setPattern(pattern: Pattern): void;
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
  let schedulerTimer: ReturnType<typeof setInterval> | null = null;
  let transport: TransportLike | null = null;
  let kit: { dispose(): void } | null = null;

  let phrase: PhraseRequest | null = null;
  let phraseId = 0;
  let pads: AudioBuffer[] | null = null;
  let padsBusy = false;
  let rendering = false;
  let renderAgain = false;
  let renderTimer: ReturnType<typeof setTimeout> | null = null;
  const padSources = new Set<PadSource>();
  const meter: PadMeter = { plays: 0, lastIndex: -1, lastBufferPeak: 0, lastOutputPeak: 0 };
  let analyser: AnalyserNode | null = null;
  let meterTimer: ReturnType<typeof setInterval> | null = null;
  const retiring = new Set<{ voice: Voice; timer: ReturnType<typeof setTimeout> }>();

  const listeners = new Set<() => void>();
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
    };
  }

  let state = snapshot();

  function emit(): void {
    state = snapshot();
    for (const l of [...listeners]) l();
  }

  // ----- priming -----

  function applyGains(immediate: boolean): void {
    if (ctx === null) return;
    for (const r of rts) {
      if (r.gain === null) continue;
      const v = audibleKind(r.track.kind) ? 1 : 0;
      if (immediate) r.gain.gain.value = v;
      else r.gain.gain.setTargetAtTime(v, ctx.currentTime, GAIN_TIME_CONSTANT);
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
    master.connect(out);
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
      r.vol.connect(master);
    }
    applyGains(true);
    kit = deps.createKit(
      native.destination,
      () => pattern,
      (s) => {
        step = s;
        emit();
      },
    );
    return native;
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
      try {
        // The worklet gets its own copy of the samples: addBuffers may transfer them.
        voice = await deps.createStretchVoice(c, channelsOf(buffer).map((ch) => ch.slice()), r.lock.rate);
      } catch {
        r.stretchFailed = true;
        r.locked = false;
        r.lock = null;
        kind = "buffer";
        voice = deps.createBufferVoice(c, buffer);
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

  function activeRate(r: Runtime): number {
    return r.locked && r.lock !== null && !r.stretchFailed ? r.lock.rate : 1;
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
      return { start: phrase.start, period: (phrase.end - phrase.start) / (rate > 0 ? rate : 1) };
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
    if (g === null) return;
    const rate = anchorRuntime()?.rate ?? 1;
    const rel = (offset - g.start) / (rate > 0 ? rate : 1);
    lastBoundary = rel < 0 ? at - rel : at - (rel % g.period);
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
    if (!loop) {
      if (t >= endOfPass()) halt(0);
      return;
    }
    const g = loopGeometry();
    if (g === null) return;
    for (let n = 0; n < 64; n++) {
      const b = nextBoundary(lastBoundary, g.period, t, LOOK_AHEAD);
      if (b === null) break;
      for (const r of rts) if (isReady(r)) r.voice?.start(b, g.start);
      transport?.stop(b);
      transport?.start(b);
      lastBoundary = b;
      passStart = b;
      passOffset = g.start;
    }
  }

  function startScheduler(): void {
    if (schedulerTimer !== null) clearInterval(schedulerTimer);
    schedulerTimer = setInterval(tick, SCHEDULER_INTERVAL_MS);
  }

  function stopScheduler(): void {
    if (schedulerTimer !== null) clearInterval(schedulerTimer);
    schedulerTimer = null;
  }

  /** Stops playback. `rest` is where the playhead rests; null keeps where it was. */
  function halt(rest: number | null): void {
    playSeq += 1; // cancels a play() still preparing its voices
    if (!playing) return;
    stopPosition = rest ?? position();
    playing = false;
    step = null;
    stopScheduler();
    transport?.stop();
    for (const r of rts) r.voice?.stop();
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

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    prime() {
      if (!disposed) prime();
    },

    async play() {
      if (disposed || playing || starting) return;
      starting = true;
      const seq = ++playSeq;
      try {
        prime(); // synchronous: still inside the user's gesture
        await room.resumed?.();
        await Promise.all(rts.map((r) => queueSync(r)));
        const latencies = await Promise.all(
          rts.map((r) => (r.voice?.latency ? r.voice.latency() : Promise.resolve(0))),
        );
        if (disposed || seq !== playSeq || transport === null) return;
        const lead = Math.max(MIN_LEAD, ...latencies);
        const at = tone.now() + lead;
        const longest = longestReady();
        const from = stopPosition > 0 && stopPosition < longest ? stopPosition : 0;
        transport.start(at);
        for (const r of rts) r.voice?.start(at, from);
        playAt = at;
        playing = true;
        beginPass(at, from);
        startScheduler();
        emit();
      } finally {
        starting = false;
      }
    },

    stop: () => halt(null),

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
      tempo = clampSessionTempo(bpm);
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

    setMix(next) {
      if (disposed) return;
      mix = next;
      applyGains(false);
      emit();
    },

    playPad(index) {
      if (disposed) return { ok: false, reason: "unavailable" };
      const c = prime();
      const buf = pads?.[index];
      if (buf === undefined || master === null) {
        const cutting = padsBusy || (phrase !== null && pads === null);
        return { ok: false, reason: cutting ? "rendering" : "unavailable" };
      }
      const sound = (): void => {
        if (disposed || master === null) return;
        const t = c.currentTime;
        const fade = Math.min(PAD_FADE, buf.duration / 2);
        const g = c.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(1, t + fade);
        g.gain.setValueAtTime(1, t + buf.duration - fade);
        g.gain.linearRampToValueAtTime(0, t + buf.duration);
        g.connect(master);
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
      };
      const state = (c as { state?: string }).state;
      if (state !== undefined && state !== "running" && room.resumed !== undefined) {
        // A suspended context is resumed first, so the first pad's start is not lost.
        void room.resumed().then(sound);
      } else {
        sound();
      }
      return { ok: true };
    },
    async setPhrase(next) {
      if (disposed) return "invalid";
      if (next === null) {
        phraseId += 1;
        phrase = null;
        pads = null;
        stopPads();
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

    setPattern(next) {
      if (disposed) return;
      pattern = next;
      emit();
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
      master?.disconnect();
      out?.disconnect();
      kit?.dispose();
      kit = null;
      listeners.clear();
    },
  };

  return engine;
}
