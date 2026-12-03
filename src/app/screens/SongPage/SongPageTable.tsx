// The Song_Page's table (song-sharing 8.4): the Séance table's own hooks over a fixed Project, with nothing to edit.
//
// It reuses lanesOf, useTable, useGuests, createSceneApplier, createSongPlayer (through songPlayerOptionsOf) and
// useDesk (through programContextOf), so the song sounds as it does on the Séance table. It calls neither useProject
// nor useShelf and receives no Store, so nothing here can write to storage. It computes no gain, pan or send value:
// useDesk resolves the stored Mix and hands it to the engine. The two stand-ins handed to useDesk are never called,
// because no drag, commit or toggle callback of useDesk is wired to any control.
//
// Intro and Ending: the Séance table sounds neither today, so no Intro or Ending is passed to the player and no Ends
// function is called. The Project's `intro` and `ending` stay in the Project and are not read here.
//
// No AudioContext exists before the first gesture: useTable builds the engine without one, and the capture handlers on
// the root prime it on the first pointer or key press, as Table does.
//
// Transport: TransportBar always renders tempo, loop, volume, tap and the offering link, and cannot hide them without a
// change to a shared component. So this renders a Play and a Stop button that call the same songPlayer and table
// functions Table's Play song and Stop call.

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { RecordDetail } from "../../api/index.js";
import { parseRecordKey } from "../../audio/recordKey.js";
import type { ProjectFile } from "../../audio/projectSchema.js";
import { isEmptyScene } from "../../audio/sceneModel.js";
import { tracksOf } from "../../audio/trackPlan.js";
import { say } from "../../components/Announcer.js";
import { createSceneApplier } from "../../engine/sceneApplier.js";
import { createSongPlayer } from "../../engine/songPlayer.js";
import type { SongPlayer } from "../../engine/songPlayer.js";
import { lanesOf } from "../../lib/seance.js";
import type { Track, TrackStatus } from "../../lib/seance.js";
import { clampTempo, resolverFor } from "../../lib/projectState.js";
import { Lanes } from "../SeanceTable/Lanes.js";
import { PlayheadOverlay } from "../SeanceTable/PlayheadOverlay.js";
import { programContextOf } from "../SeanceTable/programContext.js";
import { songPlayerOptionsOf } from "../SeanceTable/songPlayerOptions.js";
import type { SongPlayerLive } from "../SeanceTable/songPlayerOptions.js";
import { useDesk } from "../SeanceTable/useDesk.js";
import { useGuests } from "../SeanceTable/useGuests.js";
import { useTable } from "../SeanceTable/useTable.js";
import { PassageMarks } from "./PassageMarks.js";
import { SectionStrip } from "./SectionStrip.js";
import { sectionStripCells } from "./sectionStripText.js";
import "./songpage.css";

/** The slice of the Host_Record the table needs. */
export type SongPageRecord = Pick<RecordDetail, "id" | "stems" | "withheld">;

export interface SongPageTableProps {
  /** The shared Project. Fixed: never edited, never saved. */
  project: ProjectFile;
  /** The Host_Record, already loaded and cleared. Guest_Records are checked and loaded by useGuests. */
  record: SongPageRecord;
  children?: ReactNode;
}

const noop = (): void => undefined;

export function SongPageTable({ project, record, children }: SongPageTableProps) {
  const lanes = useMemo(
    () => lanesOf({ id: record.id, stems: record.stems, withheld: record.withheld }),
    [record.id, record.stems, record.withheld],
  );
  const hasStems = lanes.some((l) => l.type === "stem");
  const engineTracks = useMemo<Track[]>(
    () => (hasStems ? lanes.flatMap((l) => (l.type === "withheld" ? [] : [l.track])) : []),
    [lanes, hasStems],
  );
  const shownLanes = hasStems ? lanes : lanes.filter((l) => l.type === "withheld");

  // The song's own tempo, by the séance's clamp rule. The engine reads it when it is built, so tempo-locked Lanes
  // fold to it too. SongPage is keyed by the song id, so a new song builds a new engine at its own tempo.
  const table = useTable({ cleared: true, tracks: engineTracks, sessionTempo: clampTempo(project.tempo) });
  const { state, status } = table;
  const ready = status === "ready";

  // The record's key tunes the synths, as on the Séance table.
  const musicalKey = (record.stems ?? []).find((s) => s.musicalKey !== undefined)?.musicalKey;
  const recordKey = useMemo(() => (musicalKey === undefined ? null : parseRecordKey(musicalKey)), [musicalKey]);
  const setRecordKey = table.setRecordKey;
  useEffect(() => {
    if (ready) setRecordKey(recordKey);
  }, [ready, recordKey, setRecordKey]);

  // The engine reads the Project's banks for the song's pads.
  const setEngineBanks = table.setBanks;
  useEffect(() => {
    if (ready) setEngineBanks(project.banks);
  }, [ready, project.banks, setEngineBanks]);

  // Borrowed spirits: checked and decoded by the same hook. A song that borrows loads them for the whole Project.
  const guestsRt = useGuests({ guests: project.guests, banks: project.banks, table, ready });
  const ensureGuests = guestsRt.ensureFor;
  useEffect(() => {
    ensureGuests(project.banks);
  }, [ensureGuests, project.banks, guestsRt.version]);

  // Mix parity: the same hook, over the stored Mix, with stand-ins that are never called.
  const programTracks = useMemo(() => tracksOf(programContextOf(project, lanes)), [project, lanes]);
  const deskProject = useMemo(() => ({ mix: project.mix, setMix: noop }), [project.mix]);
  useDesk({ project: deskProject, scenes: DESK_SCENES, table, rows: programTracks, guests: project.guests });

  // Scenes land on the table through the same applier the Séance table's useScenes makes.
  const laneKinds = useMemo(() => lanes.map((l) => l.kind), [lanes]);
  const withheldKinds = useMemo(() => lanes.filter((l) => l.type === "withheld").map((l) => l.kind), [lanes]);
  const sceneTable = table.sceneTable;
  const getBuffers = table.getBuffers;
  const resolve = useMemo(() => resolverFor(project, []), [project]);
  const applier = useMemo(
    () =>
      createSceneApplier({
        table: sceneTable,
        laneKinds,
        withheldKinds,
        resolvePatch: resolve,
        getDuration: (kind) => getBuffers().get(kind)?.duration ?? null,
        announce: say,
      }),
    [sceneTable, laneKinds, withheldKinds, resolve, getBuffers],
  );
  useEffect(() => () => applier.dispose(), [applier]);

  // The first time the engine is ready and every lane has settled, the first Section's Scene goes onto the table.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !ready) return;
    if (state.tracks.some((t) => t.status === "loading")) return;
    started.current = true;
    const index = project.song[0]?.sceneIndex ?? 0;
    const slot = project.scenes[index] ?? null;
    if (slot !== null && !isEmptyScene(slot)) void applier.applyNow(slot);
  }, [ready, state.tracks, applier, project.song, project.scenes]);

  // The song player is made once and reads the fixed Project through a ref.
  const songPlayerRef = useRef<SongPlayer | null>(null);
  const songLiveNow: SongPlayerLive = {
    song: project.song,
    scenes: project.scenes,
    applyNow: (scene, _index, atTime) => void applier.applyNow(scene, atTime),
    table,
    voiceLane: lanes.some((l) => l.kind === "voice" && l.type !== "withheld") ? "voice" : null,
    bandLane: lanes.some((l) => l.kind === "band" && l.type !== "withheld") ? "band" : null,
    laneKinds,
    bankIds: project.banks.map((b) => b.id),
  };
  const songLive = useRef(songLiveNow);
  songLive.current = songLiveNow;
  if (songPlayerRef.current === null) songPlayerRef.current = createSongPlayer(songPlayerOptionsOf(songLive, say));
  const songPlayer = songPlayerRef.current;
  const songState = useSyncExternalStore(songPlayer.subscribe, songPlayer.getState, songPlayer.getState);
  const songStarting = useRef(false);
  useEffect(() => () => songPlayer.stopSong(), [songPlayer]);
  // The table stopped while the song thought it was playing: the song stops too.
  useEffect(() => {
    if (!state.playing && !songStarting.current && songPlayer.getState().playing) songPlayer.stopSong();
  }, [state.playing, songPlayer]);

  // The first pointer or key press primes the audio context, inside the gesture. Retried until the engine exists.
  const primed = useRef(false);
  const prime = (): void => {
    if (primed.current || !ready) return;
    primed.current = true;
    table.prime();
  };

  const play = (): void => {
    prime();
    if (project.song.length === 0) {
      void table.play();
      return;
    }
    songStarting.current = true;
    void songPlayer.playSong().finally(() => {
      songStarting.current = false;
    });
  };
  const stop = (): void => {
    songPlayer.stopSong();
    table.stop();
  };

  const statuses: Record<string, TrackStatus> = {};
  const locks: Record<string, (typeof state.tracks)[number]["lock"]> = {};
  for (const t of state.tracks) {
    statuses[t.kind] = t.status;
    locks[t.kind] = t.lock;
  }
  const buffers = table.getBuffers();
  const anchor = state.tracks.find((t) => t.status === "ready" && buffers.has(t.kind));
  const anchorDuration = anchor === undefined ? 0 : (buffers.get(anchor.kind)?.duration ?? 0);
  const playing = state.playing || songState.playing;
  // The playing Section: null when the song is stopped. Read-only; nothing here starts audio.
  const playingIndex = songState.playing ? songState.sectionIndex : null;
  const activeScene = playingIndex === null ? null : (project.song[playingIndex]?.sceneIndex ?? null);
  const stripCells = sectionStripCells(project);

  return (
    <section className="sp-table" aria-label="The song" onPointerDownCapture={prime} onKeyDownCapture={prime}>
      <div className="sp-transport" role="group" aria-label="Transport">
        <button type="button" className="spt-btn spt-play" aria-pressed={playing} disabled={!ready} onClick={play}>
          Play
        </button>
        <button type="button" className="spt-btn spt-stop" disabled={!ready} onClick={stop}>
          Stop
        </button>
        <span className="sp-state" role="status">
          {status === "loading" ? "Raising the spirits\u2026" : playing ? "Playing" : ""}
        </span>
      </div>
      <SectionStrip cells={stripCells} playingIndex={playingIndex} />
      {status === "failed" ? (
        <p className="sp-note" role="alert">
          {table.message}{" "}
          <button type="button" className="spt-btn" onClick={table.retry}>
            Try again
          </button>
        </p>
      ) : null}
      {shownLanes.length > 0 ? (
        <div className="sp-lanes">
          <Lanes
            lanes={shownLanes}
            mix={state.mix}
            statuses={statuses}
            locks={locks}
            locked={state.tracks.filter((t) => t.locked).map((t) => t.kind)}
            stretchFailed={state.tracks.filter((t) => t.stretchFailed).map((t) => t.kind)}
            buffers={buffers}
            sessionTempo={state.tempo}
            onSolo={noop}
            onMute={noop}
            surfaceFor={(lane) => {
              const duration = buffers.get(lane.kind)?.duration ?? 0;
              return duration > 0 ? (
                <PassageMarks scenes={project.scenes} duration={duration} activeScene={activeScene} />
              ) : null;
            }}
            overlay={
              hasStems ? <PlayheadOverlay position={table.position} duration={anchorDuration} running={state.playing} /> : undefined
            }
          />
        </div>
      ) : null}
      {children}
    </section>
  );
}

const DESK_SCENES = { keepMixUndo: noop };
