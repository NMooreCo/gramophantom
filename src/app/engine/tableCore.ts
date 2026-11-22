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
import { EMPTY_MIX, effectiveMix, isAudible } from "../lib/seance.js";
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
}

export interface TableEngine {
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
  /** Plays one pad now. False when the pad has no buffer yet. */
  playPad(index: number): boolean;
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
  gain: GainNode | null;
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
  let mix: Mix = EMPTY_MIX;
  let pattern: Pattern = options.pattern ?? emptyPattern();
  let step: number | null = null;
  let playing = false;
  let playAt = 0;
  let playSeq = 0;
  let starting = false;
  let disposed = false;

  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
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
    master.connect(native.destination);
    for (const r of rts) {
      r.gain = native.createGain();
      r.gain.connect(master);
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
        transport.start(at);
        for (const r of rts) r.voice?.start(at, 0);
        playAt = at;
        playing = true;
        emit();
      } finally {
        starting = false;
      }
    },

    stop() {
      playSeq += 1; // cancels a play() still preparing its voices
      if (!playing) return;
      playing = false;
      step = null;
      transport?.stop();
      for (const r of rts) r.voice?.stop();
      emit();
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
      if (disposed) return false;
      const c = prime();
      const buf = pads?.[index];
      if (buf === undefined || master === null) return false;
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
      return true;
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
      for (const e of retiring) {
        clearTimeout(e.timer);
        e.voice.dispose();
      }
      retiring.clear();
      for (const r of rts) {
        r.voice?.dispose();
        r.voice = null;
        r.gain?.disconnect();
      }
      master?.disconnect();
      kit?.dispose();
      kit = null;
      listeners.clear();
    },
  };

  return engine;
}
