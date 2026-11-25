import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DragEvent, ReactNode } from "react";
import { api, ApiError } from "../../api/index.js";
import type { RecordDetail } from "../../api/index.js";
import { emptyPattern, togglePattern } from "../../audio/grid.js";
import { slicePeaks } from "../../audio/padwave.js";
import { Dust } from "../../components/Dust.js";
import { say } from "../../components/Announcer.js";
import { glowToken } from "../../lib/glow.js";
import { recordHash } from "../../lib/route.js";
import { lanesOf, toggleMute, toggleSolo } from "../../lib/seance.js";
import type { Track, TrackStatus } from "../../lib/seance.js";
import { useLoad } from "../../lib/useLoad.js";
import { parseRecordKey } from "../../audio/recordKey.js";
import { createLocalStore } from "../../lib/store.js";
import type { Store } from "../../lib/store.js";
import { buildStarter } from "../../audio/starter.js";
import { MAX_PITCH, MIN_PITCH } from "../../audio/rollNotes.js";
import type { SynthPart } from "../../audio/rollNotes.js";
import { useSynthDesk } from "./useSynthDesk.js";
import { KeyboardPlay } from "./KeyboardPlay.js";
import { MelodicRoll } from "./MelodicRoll.js";
import { PatchBar } from "./PatchBar.js";
import { auditionPhrase } from "../../audio/auditionPhrase.js";
import { playAudition, stopAudition } from "../../engine/audition.js";
import { MidiConnect } from "./MidiConnect.js";
import { ProjectFileBar } from "./ProjectFileBar.js";
import type { AcceptedImport } from "./ProjectFileBar.js";
import { emptyScene, isEmptyScene } from "../../audio/sceneModel.js";
import { clampTempo } from "../../lib/projectState.js";
import { SynthPanel } from "./SynthPanel.js";

const BOUNCE_HINT_ID = "st-bounce-song-hint";
import { Lamp } from "./Lamp.js";
import { SceneStrip } from "./SceneStrip.js";
import { SAVE_FAILED_MESSAGE, useProject } from "./useProject.js";
import { useScenes } from "./useScenes.js";
import { Lanes } from "./Lanes.js";
import { LaneSurface } from "./LaneSurface.js";
import { TRACK_DRAG_TYPE } from "./Lane.js";
import { Pads } from "./Pads.js";
import { PadStepRow } from "./PadStepRow.js";
import { createSongPlayer } from "../../engine/songPlayer.js";
import type { SongPlayer } from "../../engine/songPlayer.js";
import { LiveDanceCard } from "./LiveDanceCard.js";
import { BounceDialog } from "./BounceDialog.js";
import { bounceOffered, createBounceRun, realBounceRunDeps, targetLabel } from "./bounceRun.js";
import type { BounceWhat } from "./bounceRun.js";
import { createRecorder } from "../../engine/recorder.js";
import type { Recorder } from "../../engine/recorder.js";
import type { PadStepRow as PadStepRowData } from "../../audio/padStepRow.js";
import type { PadResult } from "../../engine/tableCore.js";
import { PhraseReadout } from "./PhraseReadout.js";
import { PlayheadOverlay } from "./PlayheadOverlay.js";
import { StepGrid } from "./StepGrid.js";
import { TransportBar } from "./TransportBar.js";
import { usePhrase } from "./usePhrase.js";
import { useTable } from "./useTable.js";
import "../Turntable/turntable.css";
import "./seance.css";

// The séance table: one workspace. A transport bar, a lane per stem (and the muted original) with
// one shared playhead, a phrase readout, eight pads and the step grid. The lamp is the background.
// This component holds no route logic, so the session stays mounted under the export overlay.

export const NOT_ON_TABLE = "That record is not on the table.";
export { SAVE_FAILED_MESSAGE };
export const SET_ASIDE_MESSAGE = "The saved work for this record could not be read, so the table started fresh.";
export const NO_STEMS_MESSAGE = "This record\u2019s spirits haven\u2019t been separated yet.";

/** What the screen shows before there is a record to put on the table. */
export type SeanceView =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error" }
  | { kind: "ready"; record: RecordDetail };

type Fetched = { kind: "record"; record: RecordDetail } | { kind: "missing" };

async function fetchRecord(id: string, signal: AbortSignal): Promise<Fetched> {
  try {
    const record = await api.record(id, signal);
    // Only a cleared record goes on the table. An arriving one is treated like an unknown one.
    return record.status === "cleared" ? { kind: "record", record } : { kind: "missing" };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return { kind: "missing" };
    throw e;
  }
}

export function SeanceTable({ id }: { id: string }) {
  const { result, load } = useLoad((signal) => fetchRecord(id, signal), true);
  let view: SeanceView;
  if (result.state === "ready") {
    view = result.value.kind === "missing" ? { kind: "missing" } : { kind: "ready", record: result.value.record };
  } else if (result.state === "error") {
    view = { kind: "error" };
  } else {
    view = { kind: "loading" };
  }
  return (
    <SeanceFrame
      view={view}
      backTo={recordHash(id)}
      onRetry={load}
      table={(record) => <Table key={record.id} record={record} />}
    />
  );
}

/** The screen's frame. Presentational, so it can be rendered statically. */
export function SeanceFrame({
  view,
  backTo,
  onRetry,
  table,
}: {
  view: SeanceView;
  backTo: string;
  onRetry: () => void;
  table: (record: RecordDetail) => ReactNode;
}) {
  return (
    <div className="shop seance">
      <Dust />
      <header className="st-top">
        <a className="back-link" href={backTo}>
          <span aria-hidden="true">&larr; </span>Back to the turntable
        </a>
      </header>
      <main className="tt-main">
        {view.kind === "loading" ? (
          <p className="shop-note" role="status">
            Lighting the lamp…
          </p>
        ) : null}
        {view.kind === "missing" ? (
          <p className="shop-note" role="alert">
            {NOT_ON_TABLE}
          </p>
        ) : null}
        {view.kind === "error" ? (
          <p className="shop-note" role="alert">
            The shop could not be reached.{" "}
            <button type="button" className="link-button" onClick={onRetry}>
              Try again
            </button>
          </p>
        ) : null}
        {view.kind === "ready" ? table(view.record) : null}
      </main>
      <footer className="shop-foot">
        <p>Our reading of US law, not legal advice.</p>
      </footer>
    </div>
  );
}

type TableRecord = Pick<RecordDetail, "title" | "artist" | "year" | "stems"> & {
  id?: string | undefined;
  status?: RecordDetail["status"] | undefined;
  withheld?: RecordDetail["withheld"] | undefined;
  sleeve?: Pick<RecordDetail["sleeve"], "personnel"> | undefined;
  archiveCredit?: RecordDetail["archiveCredit"] | undefined;
};

/** The room itself, with its engine. */
export function Table({ record, store }: { record: TableRecord; store?: Store }) {
  const cleared = record.status === "cleared";
  const recordId = record.id;

  const lanes = useMemo(
    () => lanesOf({ id: recordId ?? "", stems: record.stems, withheld: record.withheld }),
    [recordId, record.stems, record.withheld],
  );
  const hasStems = lanes.some((l) => l.type === "stem");
  // The engine gets the stem lanes and the reference lane, or nothing when there is no stem.
  const engineTracks = useMemo<Track[]>(
    () => (hasStems ? lanes.flatMap((l) => (l.type === "withheld" ? [] : [l.track])) : []),
    [lanes, hasStems],
  );
  const shownLanes = hasStems ? lanes : lanes.filter((l) => l.type === "withheld");

  const table = useTable({ cleared, tracks: engineTracks });
  const { state, status } = table;
  const phrase = usePhrase(table, engineTracks);

  // Scenes and the saved Project. A record with no id is never saved.
  const projectStore = useMemo(() => store ?? createLocalStore(recordId === undefined ? null : undefined), [store, recordId]);
  const project = useProject({ recordId: recordId ?? "", store: projectStore });
  const laneKinds = useMemo(() => lanes.map((l) => l.kind), [lanes]);
  const withheldKinds = useMemo(() => lanes.filter((l) => l.type === "withheld").map((l) => l.kind), [lanes]);
  const songPlayerRef = useRef<SongPlayer | null>(null);
  const scenes = useScenes({
    table,
    phrase,
    project,
    laneKinds,
    withheldKinds,
    // While a Song plays, a tab is a live override until the next Section boundary.
    songOverride: (index) => {
      const player = songPlayerRef.current;
      if (player === null || !player.getState().playing) return false;
      player.overrideScene(index);
      return true;
    },
  });

  // The song player is made once. It reads the Song and the Scenes through refs, and applies Scenes through useScenes.
  const songLive = useRef({ song: project.song, scenes: project.scenes, applyNow: scenes.applyNow, table });
  songLive.current = { song: project.song, scenes: project.scenes, applyNow: scenes.applyNow, table };
  if (songPlayerRef.current === null) {
    songPlayerRef.current = createSongPlayer({
      table: {
        play: () => songLive.current.table.play(),
        stop: () => songLive.current.table.stop(),
        seek: (seconds) => songLive.current.table.seek(seconds),
        setLoop: (on) => songLive.current.table.setLoop(on),
        setDrumsOverride: (p, at) => songLive.current.table.setDrumsOverride(p, at),
        setPartMutes: (m, at) => songLive.current.table.setPartMutes(m, at),
        getState: () => songLive.current.table.sceneTable.getState(),
        onNextBoundary: (cb) => songLive.current.table.sceneTable.onNextBoundary(cb),
      },
      applyNow: (scene, index, atTime) => songLive.current.applyNow(scene, index, atTime),
      getSong: () => songLive.current.song,
      getScenes: () => songLive.current.scenes,
      announce: say,
    });
  }
  const songPlayer = songPlayerRef.current;
  const songState = useSyncExternalStore(songPlayer.subscribe, songPlayer.getState, songPlayer.getState);
  // True while a song start is in flight, so the stop it makes on the way is not read as the user's stop.
  const songStarting = useRef(false);
  const startSong = (from?: number): void => {
    songStarting.current = true;
    void songPlayer.playSong(from).finally(() => {
      songStarting.current = false;
    });
  };
  useEffect(() => () => songPlayer.stopSong(), [songPlayer]);

  // The record's key tunes the synths.
  const musicalKey = (record.stems ?? []).find((s) => s.musicalKey !== undefined)?.musicalKey;
  const recordKey = useMemo(() => (musicalKey === undefined ? null : parseRecordKey(musicalKey)), [musicalKey]);
  const setRecordKey = table.setRecordKey;
  useEffect(() => {
    if (table.status === "ready") setRecordKey(recordKey);
  }, [table.status, recordKey, setRecordKey]);

  // Synth parts live in the selected Scene; the selected part and each part's octave window are local UI state.
  const [selectedPart, setSelectedPart] = useState(0);
  const [octaves, setOctaves] = useState<Record<number, number>>({});
  const parts = scenes.parts;
  const partIndex = Math.min(Math.max(selectedPart, 0), Math.max(parts.length - 1, 0));
  const currentPart: SynthPart | undefined = parts[partIndex];
  const currentEntry = currentPart === undefined ? undefined : project.library.find((e) => e.id === currentPart.patchId);
  const defaultOctave = 60 + (recordKey === null ? 0 : recordKey.tonic);
  const octaveBase = Math.min(Math.max(octaves[partIndex] ?? defaultOctave, MIN_PITCH), MAX_PITCH - 12);
  const desk = useSynthDesk({ scenes, project, hasKey: recordKey !== null, partIndex, setSelectedPart });

  // The first pointer or key event primes the audio context (it must happen inside a gesture).
  // It is retried until the engine exists, then not again.
  const primed = useRef(false);
  const prime = (): void => {
    if (primed.current || status !== "ready") return;
    primed.current = true;
    table.prime();
  };

  // An accepted Project import replaces the Project; the effect then puts its first Scene and tempo on the table.
  const [importTick, setImportTick] = useState(0);
  const importedTempo = useRef(project.tempo);
  const onImportProject = (result: AcceptedImport): void => {
    songPlayer.stopSong();
    importedTempo.current = clampTempo(result.project.tempo);
    project.replaceProject(result);
    setImportTick((n) => n + 1);
  };
  const appliedTick = useRef(0);
  const importLive = useRef({ scenes: project.scenes, applyNow: scenes.applyNow, setTempo: table.setTempo });
  importLive.current = { scenes: project.scenes, applyNow: scenes.applyNow, setTempo: table.setTempo };
  useEffect(() => {
    if (importTick === 0 || importTick === appliedTick.current) return;
    appliedTick.current = importTick;
    const l = importLive.current;
    l.setTempo(importedTempo.current);
    l.applyNow(l.scenes[0] ?? emptyScene("A"), 0);
  }, [importTick]);
  // "Summon a starter": build from the live table, apply, then move focus to "Play song" once it is enabled.
  const playSongRef = useRef<HTMLButtonElement | null>(null);
  const [starterTick, setStarterTick] = useState(0);
  const onSummonStarter = (): void => {
    songPlayer.stopSong();
    const starter = buildStarter({
      recordKey,
      tempo: clampTempo(state.tempo),
      phrase: phrase.model.selection,
      stems: lanes.map((l) => ({ kind: l.kind, greyed: l.type === "withheld" })),
    });
    scenes.applyStarter(starter);
    setStarterTick((n) => n + 1);
  };
  useEffect(() => {
    if (starterTick > 0) playSongRef.current?.focus();
  }, [starterTick]);
  const hasContent = project.scenes.some((s) => s !== null && !isEmptyScene(s)) || project.song.length > 0;
  const projectName = `${record.artist} ${record.title}`;
  const projectForFile = useMemo(
    () => ({ ...project.currentProject(), tempo: clampTempo(state.tempo) }),
    // currentProject reads the latest state on every call; these are the values that change it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project.scenes, project.song, project.library, state.tempo],
  );

  // Held MIDI notes are let go when the table stops.
  const releaseAllSynth = table.releaseAllSynth;
  const wasPlayingMidi = useRef(false);
  useEffect(() => {
    if (wasPlayingMidi.current && !state.playing) releaseAllSynth();
    wasPlayingMidi.current = state.playing;
  }, [state.playing, releaseAllSynth]);

  // Announce playback start and stop (stop includes the end of the track).
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (state.playing !== wasPlaying.current) {
      say(state.playing ? "Playing." : "Stopped.");
      wasPlaying.current = state.playing;
    }
  }, [state.playing]);

  const [volumes, setVolumes] = useState<Record<string, number>>({});
  const [over, setOver] = useState(false);
  // Phones show one of the two instruments at a time; wider screens show both.
  const [deskTab, setDeskTab] = useState<"pads" | "roll" | "synths" | "dance">("pads");

  // Bounce: offered only for a cleared record with at least one WAV stem in the Export_Offer.
  const canBounce = hasStems && bounceOffered(record);
  const [bouncing, setBouncing] = useState<BounceWhat | null>(null);
  const bounceLive = useRef({ project, state, recordKey });
  bounceLive.current = { project, state, recordKey };
  const bounceRun = useMemo(
    () =>
      bouncing === null
        ? null
        : createBounceRun(
            record,
            bouncing,
            () => {
              const l = bounceLive.current;
              const laneRates = new Map<string, number | null>();
              for (const t of l.state.tracks) laneRates.set(t.kind, t.locked && t.lock !== null ? t.lock.rate : null);
              return {
                scenes: l.project.scenes,
                song: l.project.song,
                tempo: l.state.tempo,
                key: l.recordKey,
                resolvePatch: l.project.resolvePatch,
                laneRates,
              };
            },
            realBounceRunDeps(),
          ),
    // The record's fields are stable for this table; a new target makes a new run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bouncing],
  );
  const closeBounce = useCallback(() => setBouncing(null), []);

  // The table stopped while the Song thought it was playing: the Song stops too.
  useEffect(() => {
    if (!state.playing && !songStarting.current && songPlayer.getState().playing) songPlayer.stopSong();
  }, [state.playing, songPlayer]);

  const statuses: Record<string, TrackStatus> = {};
  const locks: Record<string, (typeof state.tracks)[number]["lock"]> = {};
  for (const t of state.tracks) {
    statuses[t.kind] = t.status;
    locks[t.kind] = t.lock;
  }

  const toggleLock = (kind: string): void => {
    const t = state.tracks.find((x) => x.kind === kind);
    if (t === undefined) return;
    void (t.locked ? table.unlockTrack(kind) : table.lockTrack(kind));
  };

  const onVolume = (kind: string, volume: number): void => {
    setVolumes((v) => ({ ...v, [kind]: volume }));
    table.setLaneVolume(kind, volume);
  };

  const draggedKind = (e: DragEvent<HTMLDivElement>): boolean => e.dataTransfer.types.includes(TRACK_DRAG_TYPE);
  const onDragOver = (e: DragEvent<HTMLDivElement>): void => {
    if (!hasStems || !draggedKind(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setOver(true);
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>): void => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    if (!hasStems || !draggedKind(e)) return;
    e.preventDefault();
    setOver(false);
    const kind = e.dataTransfer.getData(TRACK_DRAG_TYPE);
    const t = state.tracks.find((x) => x.kind === kind);
    if (t !== undefined && t.status !== "unavailable" && !t.locked) void table.lockTrack(kind);
  };

  // The buffers are read on every render; the engine's state changes re-render this component.
  const buffers = table.getBuffers();
  const anchor =
    state.tracks.find((t) => t.status === "ready" && !t.locked && buffers.has(t.kind)) ??
    state.tracks.find((t) => t.status === "ready" && buffers.has(t.kind));
  const anchorDuration = anchor === undefined ? 0 : (buffers.get(anchor.kind)?.duration ?? 0);

  const held = state.phrase;
  const heldBuffer = held ? buffers.get(held.kind) : undefined;
  const waveforms = useMemo(
    () =>
      held && heldBuffer
        ? slicePeaks(heldBuffer.getChannelData(0), heldBuffer.sampleRate, { start: held.start, end: held.end })
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [held?.kind, held?.start, held?.end, heldBuffer],
  );
  const laneLabel = (kind: string | null): string | undefined =>
    kind === null ? undefined : lanes.find((l) => l.kind === kind)?.label;

  const ready = status === "ready";

  // The recorder is not React state: it is made once, and a counter re-renders after each action.
  const [, setRecorderTick] = useState(0);
  const bump = (): void => setRecorderTick((n) => n + 1);
  const rowRef = useRef<PadStepRowData>(scenes.padSteps);
  rowRef.current = scenes.padSteps;
  const live = useRef({ playing: state.playing, setPadSteps: scenes.setPadSteps, beatPosition: table.beatPosition });
  live.current = { playing: state.playing, setPadSteps: scenes.setPadSteps, beatPosition: table.beatPosition };
  const recorderRef = useRef<Recorder | null>(null);
  if (recorderRef.current === null) {
    recorderRef.current = createRecorder({
      getState: () => ({ playing: live.current.playing }),
      beatPosition: () => live.current.beatPosition(),
      getRow: () => rowRef.current,
      setRow: (row) => {
        rowRef.current = row;
        live.current.setPadSteps(row);
      },
      announce: say,
    });
  }
  const recorder = recorderRef.current;

  // Stopping the table closes the take and turns recording off.
  useEffect(() => {
    if (!state.playing) {
      recorder.onStop();
      bump();
    }
  }, [state.playing, recorder]);

  const onRecord = (): void => {
    if (recorder.armed()) recorder.disarm();
    else recorder.arm();
    bump();
  };
  const onUndoTake = (): void => {
    recorder.undoTake();
    bump();
  };
  const onPadPlay = (i: number): PadResult => {
    const result = table.playPad(i);
    if (recorder.armed()) {
      recorder.hit(i);
      bump();
    }
    return result;
  };
  const onSetPadStep = (step: number, pad: number | null): void => {
    const next = [...rowRef.current];
    next[step] = pad;
    rowRef.current = next;
    scenes.setPadSteps(next);
  };

  // The nudge buttons send the same event as the arrow keys on a lane, sized to the lane that holds the phrase.
  const nudgePhrase = (mode: "move" | "end", delta: number): void => {
    const lane = phrase.model.lane;
    const duration = lane === null ? 0 : (buffers.get(lane)?.duration ?? 0);
    if (duration > 0) phrase.dispatch({ type: "nudge", mode, delta, duration });
  };

  return (
    <article className="st-ready" aria-labelledby="st-title" onPointerDownCapture={prime} onKeyDownCapture={prime}>
      <Lamp />
      <div className="st-heading-row">
        <h1 className="st-title" id="st-title">
          Séance<span className="st-sr-only"> table</span>
        </h1>
        <p className="st-record-line">
          {record.title} · {record.artist} · {record.year}
        </p>
      </div>
      <TransportBar
        ready={ready}
        playing={state.playing}
        tempo={state.tempo}
        loop={state.loop}
        volume={state.masterVolume}
        onPlay={() => void table.play()}
        onStop={table.stop}
        onTempo={table.setTempo}
        onLoop={table.setLoop}
        onVolume={table.setMasterVolume}
        onRewind={() => table.seek(0)}
        recordId={recordId}
        cleared={cleared}
      />

      {hasStems ? (
        <SceneStrip
          {...scenes}
          bounceSlot={
            canBounce ? (
              <button
                type="button"
                className="ss-btn"
                onClick={() => setBouncing({ kind: "scene", sceneIndex: scenes.selected })}
              >
                Bounce scene
              </button>
            ) : undefined
          }
        />
      ) : null}
      {bouncing !== null && bounceRun !== null ? (
        <BounceDialog
          target={targetLabel(bouncing)}
          start={bounceRun.start}
          deliver={bounceRun.deliver}
          onClose={closeBounce}
          announce={say}
        />
      ) : null}
      {project.saveFailed ? (
        <p className="st-quiet">
          {SAVE_FAILED_MESSAGE}
        </p>
      ) : null}
      {project.setAsideNotice ? (
        <p className="st-quiet" role="status">
          {SET_ASIDE_MESSAGE}
        </p>
      ) : null}

      <div className="st-lanes-area">
        {status === "failed" ? (
          <p className="st-failed" role="alert">
            {table.message}{" "}
            <button type="button" className="link-button" onClick={table.retry}>
              Try again
            </button>
          </p>
        ) : null}
        {!hasStems ? (
          <p className="st-quiet" role="status">
            {NO_STEMS_MESSAGE}
          </p>
        ) : null}
        {shownLanes.length > 0 ? (
          <div
            className={`st-table${over ? " st-table-over" : ""}`}
            onDragOver={onDragOver}
            onDragEnter={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
          >
            <Lanes
              lanes={shownLanes}
              mix={state.mix}
              statuses={statuses}
              locked={state.tracks.filter((t) => t.locked).map((t) => t.kind)}
              locks={locks}
              stretchFailed={state.tracks.filter((t) => t.stretchFailed).map((t) => t.kind)}
              volumes={volumes}
              buffers={buffers}
              sessionTempo={state.tempo}
              onSolo={(kind) => table.setMix(toggleSolo(state.mix, kind))}
              onMute={(kind) => table.setMix(toggleMute(state.mix, kind))}
              onToggleLock={toggleLock}
              onVolume={onVolume}
              surfaceFor={(lane) => {
                const buffer = buffers.get(lane.kind);
                if (lane.type === "withheld" || buffer === undefined || statuses[lane.kind] !== "ready") return null;
                return (
                  <LaneSurface
                    lane={lane.kind}
                    kind={lane.kind}
                    label={lane.label}
                    duration={buffer.duration}
                    glow={glowToken(lane.kind)}
                    selection={phrase.model.selection}
                    selectionLane={phrase.model.lane}
                    position={table.position}
                    dispatch={phrase.dispatch}
                    onSeek={table.seek}
                  />
                );
              }}
              overlay={
                hasStems ? (
                  <PlayheadOverlay position={table.position} duration={anchorDuration} running={state.playing} />
                ) : undefined
              }
            />
          </div>
        ) : null}
      </div>

      <div className="st-tabs" role="tablist" aria-label="Instrument">
        <button type="button" role="tab" id="st-tab-pads" aria-selected={deskTab === "pads"} aria-controls="st-pads-card" onClick={() => setDeskTab("pads")}>
          Pads
        </button>
        <button type="button" role="tab" id="st-tab-roll" aria-selected={deskTab === "roll"} aria-controls="st-roll-card" onClick={() => setDeskTab("roll")}>
          Drum roll
        </button>
        <button type="button" role="tab" id="st-tab-synths" aria-selected={deskTab === "synths"} aria-controls="st-synths-card" onClick={() => setDeskTab("synths")}>
          Synths
        </button>
        <button type="button" role="tab" id="st-tab-dance" aria-selected={deskTab === "dance"} aria-controls="st-dance-card" onClick={() => setDeskTab("dance")}>
          Dance card
        </button>
      </div>

      <section className="st-desk" aria-label="Rhythm and chops" data-tab={deskTab}>
        <div className="st-card st-pads-card" id="st-pads-card">
          <PhraseReadout
            selection={phrase.model.selection}
            laneLabel={laneLabel(phrase.model.lane)}
            note={phrase.note}
            onNudge={nudgePhrase}
          />
          <Pads
            mapped={ready}
            hasPhrase={state.phrase !== null}
            busy={state.padsBusy}
            waveforms={waveforms}
            glow={state.phrase ? glowToken(state.phrase.kind) : undefined}
            sourceLabel={laneLabel(state.phrase?.kind ?? null)}
            onPlay={onPadPlay}
          />
        </div>
        <div className="st-card st-grid-card" id="st-roll-card">
          <div className="st-roll-head">
            <h2 className="st-heading">Drum roll</h2>
            <span className="st-sub">Punch a hole to play a drum · 16 steps at {Math.round(state.tempo)} BPM, made in your browser</span>
            <button type="button" className="st-pill" disabled={!ready} onClick={() => table.setPattern(emptyPattern())}>
              Clear the roll
            </button>
          </div>
          <StepGrid
            pattern={state.pattern}
            playingStep={state.step}
            disabled={!ready}
            playing={state.playing}
            tempo={state.tempo}
            // beatPosition is in beats of the session tempo and already allows for output latency.
            getPosition={() => (table.beatPosition() * 60) / state.tempo}
            getLatency={() => 0}
            onToggle={(voice, step) => table.setPattern(togglePattern(state.pattern, voice, step))}
          />
          <PadStepRow
            row={scenes.padSteps}
            playingStep={state.step}
            onSet={onSetPadStep}
            recordArmed={recorder.armed()}
            canUndo={recorder.takes() > 0}
            onRecord={onRecord}
            onUndoTake={onUndoTake}
          />
        </div>
        <div className="st-card st-synths-card" id="st-synths-card">
          <h2 className="st-heading">Spirit synths</h2>
          <SynthPanel
            parts={parts}
            library={project.library}
            selectedPart={partIndex}
            recordKey={recordKey}
            onAddPart={desk.onAddPart}
            onRemovePart={desk.onRemovePart}
            onSelectPart={setSelectedPart}
            onChangePart={desk.onChangePart}
            onChangeParams={desk.onChangeParams}
            announce={say}
          />
          {currentPart !== undefined ? (
            <KeyboardPlay
              partLabel={`Part ${partIndex + 1}`}
              baseNote={octaveBase}
              recordKey={recordKey}
              snapMode={currentPart.snapMode}
              playing={state.playing}
              onNoteOn={(note, velocity) => table.playSynthNote(String(partIndex), note, velocity)}
              onNoteOff={(note) => table.releaseSynthNote(String(partIndex), note)}
              onPrime={table.prime}
              announce={say}
            />
          ) : null}
          {currentPart !== undefined ? (
            <MidiConnect
              recordKey={recordKey}
              scaleMode={currentPart.snapMode === "scale"}
              onNoteOn={(note, velocity) => table.playSynthNote(String(partIndex), note, velocity)}
              onNoteOff={(note) => table.releaseSynthNote(String(partIndex), note)}
              announce={say}
            />
          ) : null}
          {currentPart !== undefined ? (
            <MelodicRoll
              part={currentPart}
              recordKey={recordKey}
              octaveBase={octaveBase}
              playingStep={state.playing ? state.step : null}
              onChange={(next) => desk.onChangePart(partIndex, next)}
              onOctave={(delta) =>
                setOctaves((o) => ({
                  ...o,
                  [partIndex]: Math.min(Math.max(octaveBase + delta * 12, MIN_PITCH), MAX_PITCH - 12),
                }))
              }
              announce={say}
            />
          ) : null}
          {currentEntry !== undefined ? (
            <PatchBar
              entry={currentEntry}
              userEntries={project.userLibrary}
              scenes={project.scenes}
              onLibraryChange={desk.onLibraryChange}
              announce={say}
              onMutate={(params) => desk.onChangeParams(partIndex, params)}
              onAudition={(patch) =>
                playAudition(table, patch, auditionPhrase(recordKey), recordKey?.cents ?? 0, {
                  tempo: clampTempo(state.tempo),
                }).result
              }
              onStopAudition={stopAudition}
            />
          ) : null}
        </div>
        <div className="st-card st-dance-card" id="st-dance-card">
          <h2 className="st-heading">The dance card</h2>
          <ProjectFileBar
            project={projectForFile}
            projectName={projectName}
            openRecordId={recordId ?? ""}
            hasContent={hasContent}
            userEntries={project.userLibrary}
            saveFailed={project.saveFailed}
            onImport={onImportProject}
            announce={say}
          />
          <LiveDanceCard
            song={project.song}
            slots={scenes.slots}
            selectedScene={scenes.selected}
            playerState={songState}
            beatPosition={table.beatPosition}
            onSongChange={project.setSong}
            patchName={(id) => project.resolvePatch(id)?.name ?? null}
            onSummonStarter={onSummonStarter}
            playSongRef={playSongRef}
            onPlaySong={() => startSong()}
            onPlayFrom={(i) => startSong(i)}
            onStopSong={songPlayer.stopSong}
            onLoopSection={songPlayer.setLoopSection}
            announce={say}
            bounceSlot={
              canBounce ? (
                <>
                  <button
                    type="button"
                    className="dc-btn"
                    disabled={project.song.length === 0}
                    aria-describedby={project.song.length === 0 ? BOUNCE_HINT_ID : undefined}
                    onClick={() => setBouncing({ kind: "song" })}
                  >
                    Bounce song
                  </button>
                  {project.song.length === 0 ? (
                    <span className="dc-note" id={BOUNCE_HINT_ID}>
                      Add a section to the dance card first.
                    </span>
                  ) : null}
                </>
              ) : undefined
            }
          />
        </div>
      </section>
    </article>
  );
}
