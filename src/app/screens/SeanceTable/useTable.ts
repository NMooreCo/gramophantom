// Connects the séance table to its engine. The engine (Tone, voices, kit) is a separate chunk,
// loaded with a dynamic import only when the record is cleared and has at least one Track, so
// nothing audio-related reaches the shop-floor or turntable bundle. Engine state is mirrored into
// React with useSyncExternalStore. Every action is a stable callback that does nothing until the
// engine exists, and nothing at all if the chunk failed to load.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { emptyPattern } from "../../audio/grid.js";
import type { Pattern } from "../../audio/grid.js";
import type { PadRef, PadStepRow } from "../../audio/padStepRow.js";
import type { FilledPad, PadBank } from "../../audio/padBank.js";
import type { Chord } from "../../audio/chords.js";
import type { MixTrackId } from "../../audio/deskModel.js";
import type { MixParams } from "../../audio/mixParams.js";
import type { TransitionEffect } from "../../audio/transitions.js";
import { DEFAULT_SESSION_TEMPO } from "../../audio/tempo.js";
import * as room from "../../engine/room.js";
import type {
  LiveSynthPartConfig,
  PadResult,
  PhraseRequest,
  PhraseResult,
  TableEngine,
  TableState,
} from "../../engine/tableCore.js";
import type { RecordKey } from "../../audio/recordKey.js";
import type { Patch } from "../../audio/patchSchema.js";
import type { SynthPart } from "../../audio/rollNotes.js";
import type { NoteResult } from "../../engine/synthVoices.js";
import type { MeterSink } from "../../engine/meterClock.js";
import type { SceneTable } from "../../engine/sceneApplier.js";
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
  /** song-timing R2: Bar-locked mode for "Play song", and a stop timed to a Bar line. */
  setBarLocked(on: boolean): void;
  stopAt(at: number): void;
  setLoop(on: boolean): void;
  setMasterVolume(volume: number): void;
  lockTrack(kind: string): Promise<void>;
  unlockTrack(kind: string): Promise<void>;
  setMix(mix: Mix): void;
  setPattern(pattern: Pattern): void;
  /** Song player: drums for the Section over the Scene's pattern; null uses the Scene's own. */
  setDrumsOverride(pattern: Pattern | null, at?: number): void;
  /** Song player: part indexes silenced by the Section, on top of each part's own mute. */
  setPartMutes(mutes: ReadonlySet<number>, at?: number): void;
  /** Sets the engine's Pad_Step_Row. */
  setPadSteps(row: PadStepRow): void;
  playPad(index: number): PadResult;
  /** the-program: the Project's banks, the bank pads and their preview. */
  setBanks(banks: readonly PadBank[]): void;
  /** guest-spirits: where a borrowed Pad finds its decoded spirit. */
  setGuestSource(get: ((record: string, kind: string) => AudioBuffer | null) | null): void;
  playPadRef(ref: PadRef): PadResult;
  padUp(ref: PadRef): void;
  previewPad(pad: FilledPad): PadResult;
  setSectionMutes(mutes: { lanes: ReadonlySet<string>; banks: ReadonlySet<string> }, at?: number): void;
  setChords(chords: readonly Chord[] | null, at?: number): void;
  playTransition(effect: TransitionEffect, origin: number): void;
  /** song-form-polish R2.7: the audio-clock time the transport started while playing, else null. */
  startedAt(): number | null;
  /** Seconds into the anchor lane: live while playing, else where it stopped. 0 before the engine exists. */
  position(): number;
  /** Moves the playhead without starting playback. */
  seek(seconds: number): void;
  setLaneVolume(kind: string, volume: number): void;
  /** The playhead in beats of the session tempo (already allows for output latency). */
  beatPosition(): number;
  setPhrase(phrase: PhraseRequest | null): Promise<PhraseResult>;
  getBuffers(): ReadonlyMap<string, AudioBuffer>;
  /** The record's key (or null). Does nothing until the engine exists. */
  setRecordKey(key: RecordKey | null): void;
  /** Sets the engine's synth parts at once. Does nothing until the engine exists. */
  setSynthParts(parts: readonly SynthPart[], resolvePatch: (patchId: string) => Patch | null): void;
  /** Restarts the synth Sequence's step counter. Does nothing until the engine exists. */
  resetSynthSequence(): void;
  /** Plays a live note on a part (the part's index as a string). Answers engine-unavailable until the engine exists. */
  playSynthNote(partId: string, note: number, velocity: number, time?: number): NoteResult;
  releaseSynthNote(partId: string, note: number, time?: number): void;
  /** Creates, updates or removes (null) one live synth part, for the audition. Does nothing until the engine exists. */
  setSynthPart(partId: string, config: LiveSynthPartConfig | null): void;
  releaseAllSynth(): void;
  /** mixing-desk: applies the resolved Mix to the live desk. Does nothing until the engine exists (useDesk re-applies when it is ready). */
  setDesk(params: MixParams): void;
  /** Meters one strip or the master. Kept across the engine being built, so a panel can ask first. Returns the stop function. */
  watchDesk(id: MixTrackId | "master", sink: MeterSink): () => void;
  /** "Clear over" (R11.9): resets one meter's held over mark in the frame clock. */
  clearOver(id: MixTrackId | "master"): void;
  /** Analysers may exist from now on (the first edit, or a non-default Mix on load). */
  activateDesk(): void;
  /** The desk's notice (a Room that could not be built), else null. */
  deskNotice: string | null;
  setMetersRunning(playing: boolean, shown: boolean, visible: boolean): void;
  /** The engine slice a Scene applier needs. Stable; every call does nothing until the engine exists. */
  sceneTable: SceneTable;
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
  // Meter watches asked for before the engine existed (or kept across a rebuild); attached when it is built.
  const watchesRef = useRef(new Map<string, { id: MixTrackId | "master"; sink: MeterSink; stop: (() => void) | null }>());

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
        for (const w of watchesRef.current.values()) w.stop = built.watchDesk(w.id, w.sink);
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
      for (const w of watchesRef.current.values()) w.stop = null;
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
      audioError: null,
    }),
    [tracks],
  );

  const subscribe = useCallback(
    (listener: () => void) => (engine === null ? noopUnsubscribe : engine.subscribe(listener)),
    [engine],
  );
  const getSnapshot = useCallback(() => (engine === null ? idleState : engine.getState()), [engine, idleState]);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const getNotice = useCallback((): string | null => (engine === null ? null : engine.deskNotice), [engine]);
  const deskNotice = useSyncExternalStore(subscribe, getNotice, getNotice);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const idleRef = useRef(idleState);
  idleRef.current = idleState;
  const sceneTable = useMemo<SceneTable>(
    () => ({
      getState: () => engineRef.current?.getState() ?? idleRef.current,
      onNextBoundary: (cb) => engineRef.current?.onNextBoundary(cb) ?? noopUnsubscribe,
      setMix: (mix, at) => engineRef.current?.setMix(mix, at),
      lockTrack: (kind) => engineRef.current?.lockTrack(kind) ?? Promise.resolve(),
      unlockTrack: (kind) => engineRef.current?.unlockTrack(kind) ?? Promise.resolve(),
      setPhrase: (phrase, at) => engineRef.current?.setPhrase(phrase, at) ?? Promise.resolve("no-track"),
      setPattern: (pattern, at) => engineRef.current?.setPattern(pattern, at),
      setPadSteps: (row, at) => engineRef.current?.setPadSteps(row, at),
      resetSynthSequence: (at) => engineRef.current?.resetSynthSequence(at),
      setSynthParts: (parts, resolve, at) => engineRef.current?.setSynthParts(parts, resolve, at),
    }),
    [],
  );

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
      setDrumsOverride: (p: Pattern | null, at?: number) => engineRef.current?.setDrumsOverride(p, at),
      setPartMutes: (mutes: ReadonlySet<number>, at?: number) => engineRef.current?.setPartMutes(mutes, at),
      setPadSteps: (row: PadStepRow) => engineRef.current?.setPadSteps(row),
      playPad: (index: number): PadResult => engineRef.current?.playPad(index) ?? { ok: false, reason: "unavailable" },
      setBanks: (banks: readonly PadBank[]) => engineRef.current?.setBanks(banks),
      setGuestSource: (get: ((record: string, kind: string) => AudioBuffer | null) | null) => engineRef.current?.setGuestSource(get),
      playPadRef: (ref: PadRef): PadResult => engineRef.current?.playPadRef(ref) ?? { ok: false, reason: "unavailable" },
      padUp: (ref: PadRef) => engineRef.current?.padUp(ref),
      previewPad: (pad: FilledPad): PadResult => engineRef.current?.previewPad(pad) ?? { ok: false, reason: "unavailable" },
      setSectionMutes: (m: { lanes: ReadonlySet<string>; banks: ReadonlySet<string> }, at?: number) =>
        engineRef.current?.setSectionMutes(m, at),
      setChords: (c: readonly Chord[] | null, at?: number) => engineRef.current?.setChords(c, at),
      playTransition: (e: TransitionEffect, origin: number) => engineRef.current?.playTransition(e, origin),
      startedAt: (): number | null => engineRef.current?.startedAt() ?? null,
      setBarLocked: (on: boolean) => engineRef.current?.setBarLocked(on),
      stopAt: (at: number) => engineRef.current?.stopAt(at),
      position: (): number => engineRef.current?.position() ?? 0,
      seek: (seconds: number) => engineRef.current?.seek(seconds),
      setLaneVolume: (kind: string, volume: number) => engineRef.current?.setLaneVolume(kind, volume),
      beatPosition: (): number => engineRef.current?.beatPosition() ?? 0,
      setPhrase: (phrase: PhraseRequest | null): Promise<PhraseResult> =>
        engineRef.current?.setPhrase(phrase) ?? Promise.resolve("no-track"),
      getBuffers: (): ReadonlyMap<string, AudioBuffer> => engineRef.current?.getBuffers() ?? NO_BUFFERS,
      setRecordKey: (key: RecordKey | null) => engineRef.current?.setRecordKey(key),
      setSynthParts: (parts: readonly SynthPart[], resolvePatch: (patchId: string) => Patch | null) =>
        engineRef.current?.setSynthParts(parts, resolvePatch),
      resetSynthSequence: () => engineRef.current?.resetSynthSequence(),
      playSynthNote: (partId: string, note: number, velocity: number, time?: number): NoteResult =>
        engineRef.current?.playSynthNote(partId, note, velocity, time) ?? {
          ok: false,
          reason: "engine-unavailable",
        },
      releaseSynthNote: (partId: string, note: number, time?: number) =>
        engineRef.current?.releaseSynthNote(partId, note, time),
      setSynthPart: (partId: string, config: LiveSynthPartConfig | null) =>
        engineRef.current?.setSynthPart(partId, config),
      releaseAllSynth: () => engineRef.current?.releaseAllSynth(),
      setDesk: (params: MixParams) => engineRef.current?.setDesk(params),
      activateDesk: () => engineRef.current?.activateDesk(),
      clearOver: (id: MixTrackId | "master") => engineRef.current?.clearOver(id),
      setMetersRunning: (playing: boolean, shown: boolean, visible: boolean) =>
        engineRef.current?.setMetersRunning(playing, shown, visible),
      watchDesk: (id: MixTrackId | "master", sink: MeterSink): (() => void) => {
        const map = watchesRef.current;
        map.get(id)?.stop?.();
        const entry = { id, sink, stop: engineRef.current?.watchDesk(id, sink) ?? null };
        map.set(id, entry);
        return () => {
          if (map.get(id) !== entry) return;
          entry.stop?.();
          map.delete(id);
        };
      },
    }),
    [],
  );

  const status: TableStatus = !wanted ? "idle" : failed ? "failed" : engine === null ? "loading" : "ready";

  return {
    status,
    message: status === "failed" ? TABLE_FAILED_MESSAGE : null,
    retry,
    state,
    deskNotice,
    sceneTable,
    ...actions,
  };
}
