// song-timing part 2: a fake-clock rig over the real table core, scene applier and song player.
// The clock moves in scheduler-sized steps and microtasks flush between them, so an async Scene apply (a lock
// change, then the phrase) lands as it would in the browser. Every transport start is a pass start: play, seek or
// loop restart. The rig records boundary times, Section starts, transport starts and the time the song stopped.
import { vi } from "vitest";
import { emptyScene } from "../../../src/app/audio/sceneModel";
import type { SceneSlot } from "../../../src/app/audio/sceneModel";
import type { Song } from "../../../src/app/audio/songTimeline";
import { createSceneApplier } from "../../../src/app/engine/sceneApplier";
import { createSongPlayer } from "../../../src/app/engine/songPlayer";
import type { SongPlayerOptions } from "../../../src/app/engine/songPlayer";
import { createTableCore, SCHEDULER_INTERVAL_MS } from "../../../src/app/engine/tableCore";
import type { TableDeps, TableEngine } from "../../../src/app/engine/tableCore";
import type { Voice } from "../../../src/app/engine/stretcher";
import type { Track } from "../../../src/app/lib/seance";
import { songPlayerOptionsOf } from "../../../src/app/screens/SeanceTable/songPlayerOptions";
import type { SongPlayerLive } from "../../../src/app/screens/SeanceTable/songPlayerOptions";

/** Stem length in seconds: long enough for any phrase the generators make. */
export const STEM_SECONDS = 600;
/** The voice stem's own tempo, so a locked Scene stretches it. */
export const STEM_TEMPO = 100;

export interface SceneSpec {
  /** Phrase start, source seconds. */
  start: number;
  /** Phrase length in Bars at the song's tempo. */
  bars: number;
  /** The voice Lane tempo-locked in this Scene. */
  locked: boolean;
}

export interface TimingRun {
  /** Audio time of the song's Bar 0. */
  t0: number;
  bar: number;
  /** Every boundary listener time. */
  boundaries: number[];
  /** Audio time each Section started, in play order. */
  sectionStarts: number[];
  /** Every transport start time after the first: loop restarts and seeks. */
  restarts: number[];
  /** When the song's audio stopped (the stop time the table was given), or null if it never stopped. */
  endedAt: number | null;
  /** Whether the table was still playing after the run. */
  stillPlaying: boolean;
}

function fakeGain() {
  return {
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

/** Builds one scene slot per spec. Phrase source length is bars x Bar x the rate the Lane plays at. */
export function scenesOf(specs: readonly SceneSpec[], tempo: number, rateOf: (locked: boolean) => number): SceneSlot[] {
  const bar = 240 / tempo;
  return specs.map((s, i) => ({
    ...emptyScene(`S${i}`),
    lanes: { voice: { solo: false, mute: false, locked: s.locked } },
    phrase: { kind: "voice", start: s.start, end: s.start + s.bars * bar * rateOf(s.locked) },
  }));
}

/**
 * Plays `song` over `specs` at `tempo` to the end and returns what happened. `wiring` picks the table handed to the
 * player: "engine" passes the engine itself, "page" goes through songPlayerOptionsOf as the Song_Page and the séance do.
 */
export async function runSong(
  tempo: number,
  specs: readonly SceneSpec[],
  song: Song,
  wiring: "engine" | "page" = "page",
): Promise<TimingRun> {
  vi.useFakeTimers();
  const raw = { currentTime: 3, destination: {}, createGain: vi.fn(fakeGain) };
  const ctx = raw as unknown as AudioContext;
  // The end of the song: a timed transport stop with no start after it, or the moment the table halted.
  let lastStart = -Infinity;
  let timedStop: number | null = null;
  let haltedAt: number | null = null;
  const transportStarts: number[] = [];
  const transport = {
    bpm: { value: 0 },
    start: vi.fn((at?: number) => {
      const t = at ?? raw.currentTime;
      transportStarts.push(t);
      lastStart = t;
      timedStop = null;
    }),
    stop: vi.fn((at?: number) => {
      if (at !== undefined && at > lastStart + 1e-9) timedStop = timedStop === null ? at : Math.min(timedStop, at);
    }),
  };
  const fakeVoice = (): Voice =>
    ({
      start: vi.fn(),
      stop: vi.fn(),
      setRate: vi.fn(),
      dispose: vi.fn(),
      connect: vi.fn(),
      position: () => 0,
    }) as unknown as Voice;
  const voiceTrack: Track = { kind: "voice", label: "voice", sources: [{ format: "mp3", url: "/v.mp3", bytes: 1 }], tempoBpm: STEM_TEMPO };
  const deps: TableDeps = {
    tone: { setContext: vi.fn(), now: () => raw.currentTime, getTransport: () => transport },
    room: { ensure: () => ctx, resumed: () => Promise.resolve() },
    loadStems: async (list, o) => {
      const buffer = { duration: STEM_SECONDS, sampleRate: 44100, numberOfChannels: 1, getChannelData: () => new Float32Array(16) };
      const out = list.map((t: Track) => ({ kind: t.kind, status: "ready" as const, buffer: buffer as unknown as AudioBuffer, format: "mp3" as const }));
      out.forEach((r) => o.onSettled?.(r));
      return out;
    },
    createBufferVoice: fakeVoice,
    createStretchVoice: async () => fakeVoice(),
    createKit: () => ({ dispose: vi.fn() }),
    renderSlices: async () => [],
  };
  const engine: TableEngine = createTableCore(deps, { tracks: [voiceTrack], sessionTempo: tempo });
  try {
    await engine.whenLoaded();
    // The rate a locked voice plays at, as the engine computes it.
    await engine.lockTrack("voice");
    const lockedRate = engine.getState().tracks[0]?.lock?.rate ?? 1;
    await engine.unlockTrack("voice");
    const scenes = scenesOf(specs, tempo, (locked) => (locked ? lockedRate : 1));

    const applier = createSceneApplier({
      table: engine,
      laneKinds: ["voice"],
      withheldKinds: [],
      resolvePatch: () => null,
      getDuration: () => STEM_SECONDS,
      announce: () => undefined,
    });
    const applyNow: SongPlayerOptions["applyNow"] = (scene, _i, at) => applier.applyNow(scene, at);
    const options: SongPlayerOptions =
      wiring === "engine"
        ? { table: engine, applyNow, getSong: () => song, getScenes: () => scenes, announce: () => undefined }
        : songPlayerOptionsOf(
            {
              current: {
                song,
                scenes,
                applyNow,
                table: tableHandle(engine),
                voiceLane: null,
                bandLane: null,
                laneKinds: ["voice"],
                bankIds: [],
              } as SongPlayerLive,
            },
            () => undefined,
          );
    const player = createSongPlayer(options);

    const boundaries: number[] = [];
    let lastBoundary = 0;
    engine.onNextBoundary((t) => {
      boundaries.push(t);
      lastBoundary = t;
    });
    const sectionStarts: number[] = [];
    let shown = -1;
    // The rig's listener is added before the player's, so it has seen the boundary the player moves on at.
    player.subscribe(() => {
      const s = player.getState();
      if (!s.playing || s.sectionIndex === shown) return;
      if (shown >= 0) sectionStarts.push(lastBoundary);
      shown = s.sectionIndex;
    });
    engine.subscribe(() => {
      if (haltedAt === null && transportStarts.length > 0 && !engine.getState().playing) haltedAt = raw.currentTime;
    });
    await player.playSong();
    const t0 = engine.startedAt() ?? NaN;
    sectionStarts.unshift(t0);
    const bar = 240 / tempo;
    const total = song.reduce((n, s) => n + s.bars, 0);
    const until = t0 + total * bar + 1;
    while (raw.currentTime < until) {
      raw.currentTime = Math.min(until, raw.currentTime + SCHEDULER_INTERVAL_MS / 1000);
      await vi.advanceTimersByTimeAsync(SCHEDULER_INTERVAL_MS);
    }
    const stillPlaying = engine.getState().playing;
    const ends = [timedStop as number | null, haltedAt as number | null].filter((x): x is number => x !== null);
    const endedAt = ends.length === 0 ? null : Math.min(...ends);
    player.dispose();
    applier.dispose();
    return { t0, bar, boundaries, sectionStarts, restarts: transportStarts.slice(1), endedAt, stillPlaying };
  } finally {
    engine.dispose();
    vi.useRealTimers();
  }
}

/** The slice of useTable's return songPlayerOptionsOf reads, over the engine. */
function tableHandle(engine: TableEngine): SongPlayerLive["table"] {
  const e = engine as unknown as Record<string, unknown>;
  return {
    ...e,
    sceneTable: { getState: () => engine.getState(), onNextBoundary: (cb: (t: number) => void) => engine.onNextBoundary(cb) },
  } as unknown as SongPlayerLive["table"];
}

/** True when `t` lies on the Bar grid from `t0`. */
export function onGrid(t: number, t0: number, bar: number, eps = 1e-6): boolean {
  const n = (t - t0) / bar;
  return Math.abs(n - Math.round(n)) * bar < eps;
}

/** Expected Section start times: t0 plus the sum of the earlier Sections' bars. */
export function expectedStarts(song: Song, t0: number, bar: number): number[] {
  let acc = 0;
  return song.map((s) => {
    const at = t0 + acc * bar;
    acc += s.bars;
    return at;
  });
}

/** A scene spec helper for examples. */
export const sceneSpec = (start: number, bars: number, locked = false): SceneSpec => ({ start, bars, locked });
