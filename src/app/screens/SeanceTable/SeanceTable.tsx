import { useEffect, useMemo, useRef, useState } from "react";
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
import { Lamp } from "./Lamp.js";
import { Lanes } from "./Lanes.js";
import { LaneSurface } from "./LaneSurface.js";
import { TRACK_DRAG_TYPE } from "./Lane.js";
import { Pads } from "./Pads.js";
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
    <SeanceFrame view={view} backTo={recordHash(id)} onRetry={load} table={(record) => <Table record={record} />} />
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
};

/** The room itself, with its engine. */
export function Table({ record }: { record: TableRecord }) {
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

  // The first pointer or key event primes the audio context (it must happen inside a gesture).
  // It is retried until the engine exists, then not again.
  const primed = useRef(false);
  const prime = (): void => {
    if (primed.current || status !== "ready") return;
    primed.current = true;
    table.prime();
  };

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
  const [deskTab, setDeskTab] = useState<"pads" | "roll">("pads");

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
            onPlay={(i) => table.playPad(i)}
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
        </div>
      </section>
    </article>
  );
}
