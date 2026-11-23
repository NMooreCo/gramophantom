// Connects the séance table to its engine. The engine (Tone, voices, kit) is a separate chunk,
// loaded with a dynamic import only when the record is cleared and has at least one Track, so
// nothing audio-related reaches the shop-floor or turntable bundle. Engine state is mirrored into
// React with useSyncExternalStore. Every action is a stable callback that does nothing until the
// engine exists, and nothing at all if the chunk failed to load.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { emptyPattern } from "../../audio/grid.js";
import type { Pattern } from "../../audio/grid.js";
import { DEFAULT_SESSION_TEMPO } from "../../audio/tempo.js";
import * as room from "../../engine/room.js";
import type { PadResult, PhraseRequest, PhraseResult, TableEngine, TableState } from "../../engine/tableCore.js";
import { INITIAL_MIX } from "../../lib/seance.js";
import type { Mix, Track } from "../../lib/seance.js";

export const TABLE_FAILED_MESSAGE = "The room would not light. Try again.";

/** "idle": nothing to load. "loading": the engine chunk is on its way. */
export type TableStatus = "idle" | "loading" | "ready" | "failed";

export interface UseTableInput {
  /** The rights gate cleared this record. Nothing loads otherwise. */
  cleared: boolean;
  /** The engine's tracks: the stem lanes and the reference lane (from `lanesOf`), in lane order. Empty loads nothing. */
  tracks: readonly Track[];
  sessionTempo?: number;
  pattern?: Pattern;
}

export interface UseTable {
  status: TableStatus;
  /** Set when status is "failed". */
  message: string | null;
  /** Tries the chunk load again. Does nothing unless status is "failed". */
  retry(): void;
  state: TableState;
  prime(): void;
  play(): Promise<void>;
  stop(): void;
  setTempo(bpm: number): void;
  setLoop(on: boolean): void;
  setMasterVolume(volume: number): void;
  lockTrack(kind: string): Promise<void>;
  unlockTrack(kind: string): Promise<void>;
  setMix(mix: Mix): void;
  setPattern(pattern: Pattern): void;
  playPad(index: number): PadResult;
  /** Seconds into the anchor lane: live while playing, else where it stopped. 0 before the engine exists. */
  position(): number;
  /** Moves the playhead without starting playback. */
  seek(seconds: number): void;
  setLaneVolume(kind: string, volume: number): void;
  /** The playhead in beats of the session tempo (already allows for output latency). */
  beatPosition(): number;
  setPhrase(phrase: PhraseRequest | null): Promise<PhraseResult>;
  getBuffers(): ReadonlyMap<string, AudioBuffer>;
}

const NO_BUFFERS: ReadonlyMap<string, AudioBuffer> = new Map();
const noopUnsubscribe = (): void => undefined;

export function useTable(input: UseTableInput): UseTable {
  const { cleared, tracks, sessionTempo, pattern } = input;
  const wanted = cleared && tracks.length > 0;

  const [engine, setEngine] = useState<TableEngine | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const engineRef = useRef<TableEngine | null>(null);

  // Options are read when the engine is built; later changes to them do not rebuild it.
  const optionsRef = useRef({ sessionTempo, pattern });
  optionsRef.current = { sessionTempo, pattern };

  useEffect(() => {
    room.setSeanceOpen(true);
    return () => room.setSeanceOpen(false);
  }, []);

  useEffect(() => {
    if (!wanted) return;
    const abort = new AbortController();
    let built: TableEngine | null = null;
    setFailed(false);
    import("../../engine/table.js")
      .then(({ createTable }) => {
        if (abort.signal.aborted) return;
        built = createTable({
          tracks,
          sessionTempo: optionsRef.current.sessionTempo,
          pattern: optionsRef.current.pattern,
          signal: abort.signal,
        });
        engineRef.current = built;
        setEngine(built);
      })
      .catch(() => {
        if (abort.signal.aborted) return;
        built?.dispose();
        built = null;
        engineRef.current = null;
        setEngine(null);
        setFailed(true);
      });
    return () => {
      abort.abort();
      built?.dispose();
      built = null;
      engineRef.current = null;
      setEngine(null);
    };
  }, [wanted, tracks, attempt]);

  const idleState = useMemo<TableState>(
    () => ({
      playing: false,
      tempo: optionsRef.current.sessionTempo ?? DEFAULT_SESSION_TEMPO,
      mix: INITIAL_MIX,
      tracks: tracks.map((t) => ({
        kind: t.kind,
        label: t.label,
        status: "loading",
        locked: false,
        lock: null,
        stretchFailed: false,
        audible: true,
      })),
      pattern: optionsRef.current.pattern ?? emptyPattern(),
      step: null,
      phrase: null,
      padsReady: false,
      padsBusy: false,
      loop: false,
      masterVolume: 1,
    }),
    [tracks],
  );

  const subscribe = useCallback(
    (listener: () => void) => (engine === null ? noopUnsubscribe : engine.subscribe(listener)),
    [engine],
  );
  const getSnapshot = useCallback(() => (engine === null ? idleState : engine.getState()), [engine, idleState]);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const actions = useMemo(
    () => ({
      prime: () => engineRef.current?.prime(),
      play: () => engineRef.current?.play() ?? Promise.resolve(),
      stop: () => engineRef.current?.stop(),
      setTempo: (bpm: number) => engineRef.current?.setTempo(bpm),
      setLoop: (on: boolean) => engineRef.current?.setLoop(on),
      setMasterVolume: (volume: number) => engineRef.current?.setMasterVolume(volume),
      lockTrack: (kind: string) => engineRef.current?.lockTrack(kind) ?? Promise.resolve(),
      unlockTrack: (kind: string) => engineRef.current?.unlockTrack(kind) ?? Promise.resolve(),
      setMix: (mix: Mix) => engineRef.current?.setMix(mix),
      setPattern: (p: Pattern) => engineRef.current?.setPattern(p),
      playPad: (index: number): PadResult => engineRef.current?.playPad(index) ?? { ok: false, reason: "unavailable" },
      position: (): number => engineRef.current?.position() ?? 0,
      seek: (seconds: number) => engineRef.current?.seek(seconds),
      setLaneVolume: (kind: string, volume: number) => engineRef.current?.setLaneVolume(kind, volume),
      beatPosition: (): number => engineRef.current?.beatPosition() ?? 0,
      setPhrase: (phrase: PhraseRequest | null): Promise<PhraseResult> =>
        engineRef.current?.setPhrase(phrase) ?? Promise.resolve("no-track"),
      getBuffers: (): ReadonlyMap<string, AudioBuffer> => engineRef.current?.getBuffers() ?? NO_BUFFERS,
    }),
    [],
  );

  const status: TableStatus = !wanted ? "idle" : failed ? "failed" : engine === null ? "loading" : "ready";

  return {
    status,
    message: status === "failed" ? TABLE_FAILED_MESSAGE : null,
    retry,
    state,
    ...actions,
  };
}
