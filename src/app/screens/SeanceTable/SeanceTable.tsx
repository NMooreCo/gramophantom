import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DragEvent, ReactNode } from "react";
import { api, ApiError } from "../../api/index.js";
import type { RecordDetail } from "../../api/index.js";
import { emptyPattern, togglePattern } from "../../audio/grid.js";
import { slicePeaks } from "../../audio/padwave.js";
import { ROUTE_FAILED, SEANCE_WAIT, SeanceShell } from "../../components/ScreenFrame.js";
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
import type { Starter, StarterInput } from "../../audio/starter.js";
import type { ProjectFile } from "../../audio/projectSchema.js";
import { STARTER_FORM } from "../../audio/shelf.js";
import type { ShelfForm } from "../../audio/shelf.js";
import { songTag } from "../../audio/songTag.js";
import { useShelf } from "./useShelf.js";
import type { ShelfOutcome } from "./useShelf.js";
import { ActiveSongName, SongShelf } from "./SongShelf.js";
import { ShareControl, shareProjectText } from "./ShareControl.js";
import { takeHearIntent } from "../../lib/hearIntent.js";
import { guideFlagSet, setGuideFlag } from "../../lib/guideFlag.js";
import { SeanceGuide, GUIDE_STEP_LABELS, GUIDE_STEP_NOTES } from "./SeanceGuide.js";
import type { GuideStep, GuideStepId } from "./SeanceGuide.js";
import { MAX_PITCH, MIN_PITCH } from "../../audio/rollNotes.js";
import { openWindow } from "../../audio/rollWindow.js";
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
import { clampTempo, embedUsed, initialProject, projectWithLiveTempo, restore } from "../../lib/projectState.js";
import { SynthPanel } from "./SynthPanel.js";

const BOUNCE_HINT_ID = "st-bounce-song-hint";
import { Lamp } from "./Lamp.js";
import { SceneStrip } from "./SceneStrip.js";
import { SAVE_FAILED_MESSAGE, useProject } from "./useProject.js";
import { useScenes } from "./useScenes.js";
import { useVariations } from "./useVariations.js";
import { VariationPanel } from "./VariationPanel.js";
import { VaryRepeats } from "./VaryRepeats.js";
import { Lanes } from "./Lanes.js";
import { LaneSurface } from "./LaneSurface.js";
import { TRACK_DRAG_TYPE } from "./Lane.js";
import { PadBankPanel, SLICE_DRAG_TYPE } from "./PadBankPanel.js";
import type { LaneSelection } from "./PadBankPanel.js";
import { PadEditor } from "./PadEditor.js";
import { useBanks } from "./useBanks.js";
import { ChopPanel } from "./ChopPanel.js";
import { ModeBar } from "./ModeBar.js";
import type { Mode } from "./ModeBar.js";
import { Program } from "./Program.js";
import { ShapePanel } from "./ShapePanel.js";
import { readShapeFlag, writeShapeFlag } from "../../lib/storageKeys.js";
import { SectionEditor, songRefusalText } from "./SectionEditor.js";
import { StarterConfirm } from "./StarterConfirm.js";
import { MixPanel } from "./MixPanel.js";
import { useDesk } from "./useDesk.js";
import { stripNeverPlays } from "../../audio/mixTracks.js";
import { scheduleSong } from "../../audio/bounceSchedule.js";
import type { MixTrackId } from "../../audio/deskModel.js";
import { ChordCells, NO_KEY_NOTE } from "./ChordRow.js";
import { FormBar } from "./FormBar.js";
import { TransitionCell } from "./TransitionsRow.js";
import { FORM_LABEL } from "../../audio/forms.js";
import { chordLabel, setChord } from "../../audio/chords.js";
import { tracksOf } from "../../audio/trackPlan.js";
import type { ProgramContext } from "../../audio/trackPlan.js";
import { trackGlow } from "../../lib/trackGlow.js";
import { addSection } from "../../audio/songTimeline.js";
import { SCENE_LETTERS, sceneLengthBars } from "../../audio/sceneModel.js";
import { useChop } from "./useChop.js";
import { programContextOf } from "./programContext.js";
import { defaultPadSettings, emptyBank, fillFrom as fillBankFrom } from "../../audio/padBank.js";
import type { ChopSlice } from "../../audio/onsets.js";
import { MAX_PAD_LABEL, MIN_PAD_SLICE, bankLetter, clearPad, setPad, setPadSetting, setPadSlice, validLabel } from "../../audio/padBank.js";
import type { PadSettings } from "../../audio/padBank.js";
import type { PadRef } from "../../audio/padStepRow.js";
import { peaksOf } from "../../audio/peaks.js";
import type { StarterLaneInput } from "../../audio/starter.js";
import { starterStretch } from "../../audio/starterBanks.js";
import { findOnsets } from "../../audio/onsets.js";
import { measureLoudness } from "../../engine/laneLoudness.js";
import { PadStepRow } from "./PadStepRow.js";
import { createSongPlayer } from "../../engine/songPlayer.js";
import { songPlayerOptionsOf } from "./songPlayerOptions.js";
import type { SongPlayer } from "../../engine/songPlayer.js";
import { LiveDanceCard } from "./LiveDanceCard.js";
import { BounceDialog, getDryStems } from "./BounceDialog.js";
import { useGuests } from "./useGuests.js";
import { guestHintLine, guestShortTitle, upsertGuestEntry, usedGuestIds, usedGuestKinds } from "../../audio/guestEntry.js";
import { fillEmptyFrom, guestPadLabel } from "../../audio/guestFill.js";
import { ribbonLabel } from "../../lib/seance.js";
import type { GuestFillRequest } from "./guestPicker/GuestPicker.js";
import type { GuestPadStatus } from "./PadBankPanel.js";

// The picker and everything only it needs load as their own chunk, the first time they are wanted.
const loadGuestPicker = () => import("./guestPicker/GuestPicker.js");
const GuestPicker = lazy(() => loadGuestPicker().then((m) => ({ default: m.GuestPicker })));
import { bounceOffered, createBounceRun, createStemBounceRun, realBounceRunDeps, realStemBounceRunDeps, targetLabel } from "./bounceRun.js";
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
/** first-load R4.5: identifies the séance table's screen chunk; check:bundle fails if it reaches the entry chunk. */
SeanceTable.chunkMarker = "__GRAMOPHANTOM_SEANCE_CHUNK__";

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
    <SeanceShell backTo={backTo}>
      {view.kind === "loading" ? (
        <p className="shop-note" role="status">
          {SEANCE_WAIT}
        </p>
      ) : null}
      {view.kind === "missing" ? (
        <p className="shop-note" role="alert">
          {NOT_ON_TABLE}
        </p>
      ) : null}
      {view.kind === "error" ? (
        <p className="shop-note" role="alert">
          {ROUTE_FAILED}{" "}
          <button type="button" className="link-button" onClick={onRetry}>
            Try again
          </button>
        </p>
      ) : null}
      {view.kind === "ready" ? table(view.record) : null}
    </SeanceShell>
  );
}

type TableRecord = Pick<RecordDetail, "title" | "artist" | "year" | "stems"> & {
  id?: string | undefined;
  status?: RecordDetail["status"] | undefined;
  withheld?: RecordDetail["withheld"] | undefined;
  sleeve?: Pick<RecordDetail["sleeve"], "personnel"> & { crate?: string | undefined } | undefined;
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
  // song-shelf: the record's songs. The Active_Song drives the Project; no stored song is a Draft (songId null).
  const shelf = useShelf({ recordId: recordId ?? "", store: projectStore });
  // The form of a "Summon a starter" made on a Draft, noted on the song its first change creates.
  const draftForm = useRef<ShelfForm | undefined>(undefined);
  const project = useProject({
    recordId: recordId ?? "",
    store: projectStore,
    songId: shelf.activeId,
    shelf: {
      onSaved: (bars, at) => shelf.noteEdited(bars, at),
      onDraftChange: (file) => {
        const out = shelf.createFromDraft(file);
        if (out.ok && draftForm.current !== undefined) shelf.noteTake(draftForm.current);
        draftForm.current = undefined;
      },
    },
  });
  const banksUi = useBanks({
    banks: project.banks,
    setBanks: project.setBanks,
    scenes: project.scenes,
    setScenes: project.setScenes,
    announce: say,
  });
  // guest-spirits: the records the Project borrows from, their availability and their decoded audio.
  const guestsRt = useGuests({ guests: project.guests, banks: project.banks, table, ready: status === "ready" });
  const ensureGuests = guestsRt.ensureFor;
  const [borrowing, setBorrowing] = useState(false);
  const borrowRef = useRef<HTMLButtonElement | null>(null);
  const playingNow = state.playing;
  useEffect(() => {
    // A borrowed spirit loads when its bank is on the table or the song is about to play it (R8.1).
    ensureGuests(playingNow ? project.banks : [banksUi.currentBank]);
  }, [ensureGuests, playingNow, project.banks, banksUi.currentBank, guestsRt.version]);
  useEffect(() => {
    if (project.guests.length > 0) void loadGuestPicker();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const guestOf = (id: string) => project.guests.find((g) => g.id === id);
  const guestStatus = (id: string, kind: string): GuestPadStatus => {
    const s = guestsRt.statusOf(id);
    if (s === "unavailable") return "unavailable";
    return s === "ok" && guestsRt.cache.get(id, kind) !== null ? "ok" : "loading";
  };
  const laneKinds = useMemo(() => lanes.map((l) => l.kind), [lanes]);
  const withheldKinds = useMemo(() => lanes.filter((l) => l.type === "withheld").map((l) => l.kind), [lanes]);
  const songPlayerRef = useRef<SongPlayer | null>(null);
  // song-shelf R1.7: until the user first presses a key or a pointer after a load or a song switch, the table's
  // own Scene snapshot is not a change, so a Draft stays unsaved and a song's edited time stays.
  const userActed = useRef(false);
  useEffect(() => {
    const acted = (): void => {
      userActed.current = true;
    };
    window.addEventListener("pointerdown", acted, true);
    window.addEventListener("keydown", acted, true);
    return () => {
      window.removeEventListener("pointerdown", acted, true);
      window.removeEventListener("keydown", acted, true);
    };
  }, []);
  const scenes = useScenes({
    table,
    phrase,
    project,
    laneKinds,
    withheldKinds,
    settling: () => !userActed.current,
    // While a Song plays, a tab is a live override until the next Section boundary.
    songOverride: (index) => {
      const player = songPlayerRef.current;
      if (player === null || !player.getState().playing) return false;
      player.overrideScene(index);
      return true;
    },
  });

  // The song player is made once. It reads the Song and the Scenes through refs, and applies Scenes through useScenes.
  const voiceLane = lanes.some((l) => l.kind === "voice" && l.type !== "withheld") ? "voice" : null;
  const songLiveNow = {
    song: project.song,
    scenes: project.scenes,
    applyNow: scenes.applyNow,
    table,
    voiceLane,
    bandLane: lanes.some((l) => l.kind === "band" && l.type !== "withheld") ? "band" : null,
    laneKinds: lanes.map((l) => l.kind),
    bankIds: project.banks.map((b) => b.id),
  };
  const songLive = useRef(songLiveNow);
  songLive.current = songLiveNow;
  if (songPlayerRef.current === null) {
    songPlayerRef.current = createSongPlayer(songPlayerOptionsOf(songLive, say));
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
  // the-program R23: the roll opens on the octave that holds the part's notes (C2 for an empty bass).
  const currentIsBass = currentPart !== undefined && project.resolvePatch(currentPart.patchId)?.engine === "upright-bass";
  const defaultOctave = currentPart === undefined ? 60 : openWindow(currentPart.notes, currentIsBass);
  const octaveBase = Math.min(Math.max(octaves[partIndex] ?? defaultOctave, MIN_PITCH), MAX_PITCH - 12);
  const desk = useSynthDesk({ scenes, project, hasKey: recordKey !== null, partIndex, setSelectedPart });
  // scene-variations: made once, above both modes, so the Program header can use it too (task 3.2).
  const variations = useVariations({
    scenes,
    project,
    recordId: recordId ?? "",
    recordKey,
    focusSceneTab: (index) => {
      const letter = SCENE_LETTERS[index];
      if (letter !== undefined) document.getElementById(`ss-tab-${letter}`)?.focus();
    },
  });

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
  const starterInputFor = (take: number): StarterInput => ({
    recordKey,
    tempo: clampTempo(state.tempo),
    phrase: phrase.model.selection,
    stems: lanes.map((l) => {
      const bpm = (record.stems ?? []).find((s) => s.kind === l.kind)?.tempoBpm;
      return { kind: l.kind, greyed: l.type === "withheld", ...(bpm !== undefined ? { tempoBpm: bpm } : {}) };
    }),
    lanes: starterLanes(),
    ...(recordId !== undefined ? { recordId } : {}),
    ...(record.sleeve?.crate !== undefined && record.sleeve.crate !== "" ? { recordStyle: record.sleeve.crate } : {}),
    take,
  });
  // song-timing R2.12: a starter's form is its own (Intro, Verse, Chorus, Break), not a 12-bar blues, on any crate.
  const formOfTake = (_input: StarterInput, _take: number): ShelfForm => STARTER_FORM;
  // "Summon a starter" builds the next Take into the Active_Song (confirm and Undo are the caller's and useScenes').
  const onSummonStarter = (): void => {
    songPlayer.stopSong();
    const take = shelf.shelf.nextTake;
    const input = starterInputFor(take);
    const starter = buildStarter(input);
    scenes.applyStarter(starter);
    const form = formOfTake(input, take);
    if (shelf.activeId === null) draftForm.current = form;
    else shelf.noteTake(form);
    setStarterTick((n) => n + 1);
  };
  // song-shelf R2.6: put a stored song on the table the way an import does. `file` is given for a song just made.
  const adoptSong = (id: string | null, file?: ProjectFile): void => {
    songPlayer.stopSong();
    const stored = file ?? (id === null || recordId === undefined ? null : projectStore.loadSong(recordId, id).project);
    const next = stored ?? initialProject(recordId ?? "", state.tempo);
    const restored = restore(next, projectStore.loadPatchLibrary());
    importedTempo.current = clampTempo(restored.project.tempo);
    project.replaceProject(restored, { save: false });
    userActed.current = false;
    setImportTick((n) => n + 1);
  };
  const starterFile = (starter: Starter): ProjectFile => {
    const base = initialProject(recordId ?? "", state.tempo);
    const slots = [...base.scenes];
    starter.scenes.forEach((scene, i) => {
      slots[i] = scene;
    });
    return embedUsed(
      { ...base, scenes: slots, song: [...starter.song], banks: [...starter.banks], tempo: clampTempo(starter.tempo), mix: starter.mix },
      project.library,
    );
  };
  // A new Take as a new song; never replaces one (R9.2). Used by "Write another take" and "Hear it built".
  const writeTakeNow = (): ShelfOutcome => {
    songPlayer.stopSong();
    const built: { file: ProjectFile | null } = { file: null };
    const out = shelf.writeTake((take) => {
      const input = starterInputFor(take);
      const file = starterFile(buildStarter(input));
      built.file = file;
      return { file, form: formOfTake(input, take) };
    });
    if (out.ok && built.file !== null) adoptSong(out.id, built.file);
    return out;
  };
  // Every shelf action saves a pending change first, then puts the song it lands on on the table.
  const landOn = (out: ShelfOutcome): ShelfOutcome => {
    if (out.ok) adoptSong(out.id);
    return out;
  };
  const shelfHandlers = {
    onNew: (): ShelfOutcome => {
      project.flush();
      const file = initialProject(recordId ?? "", state.tempo);
      const out = shelf.newSong(file);
      if (out.ok) adoptSong(out.id, file);
      return out;
    },
    onTake: (): ShelfOutcome => {
      project.flush();
      return writeTakeNow();
    },
    onDuplicate: (): ShelfOutcome => {
      project.flush();
      return landOn(shelf.duplicate());
    },
    onRename: (raw: string): ShelfOutcome => shelf.rename(raw),
    onDelete: (): ShelfOutcome => {
      project.flush();
      return landOn(shelf.remove());
    },
    onUndo: (): ShelfOutcome => {
      project.flush();
      return landOn(shelf.undo());
    },
    onSwitch: (id: string): ShelfOutcome => {
      songPlayer.stopSong();
      project.flush();
      return landOn(shelf.switchTo(id));
    },
  };
  useEffect(() => {
    if (starterTick > 0) playSongRef.current?.focus();
  }, [starterTick]);
  const hasContent = project.scenes.some((s) => s !== null && !isEmptyScene(s)) || project.song.length > 0;
  const projectName = `${record.artist} ${record.title}`;
  const projectForFile = useMemo(
    () => projectWithLiveTempo(project.currentProject(), state.tempo),
    // currentProject reads the latest state on every call; these are the values that change it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project.scenes, project.song, project.library, project.mix, state.tempo],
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
  // the-program R11: the Mode lives in the page session only, never in the Project. Play is the default.
  const [mode, setModeRaw] = useState<Mode>("play");
  const setMode = (m: Mode): void => {
    if (m === mode) return;
    setModeRaw(m);
    say(`${m === "listen" ? "Listen" : m === "play" ? "Play" : "Arrange"} mode`);
  };
  const [selectedSection, setSelectedSection] = useState(0);
  // the-program R26.1: keep the plate's measured height (it wraps on narrow screens) as the scroll padding.
  useEffect(() => {
    if (typeof document === "undefined" || typeof ResizeObserver === "undefined") return undefined;
    const plate = document.querySelector<HTMLElement>(".st-transport");
    if (plate === null) return undefined;
    const root = document.documentElement;
    const set = (): void => {
      root.style.scrollPaddingTop = `${Math.ceil(plate.getBoundingClientRect().height) + 8}px`;
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(plate);
    return () => {
      ro.disconnect();
      root.style.removeProperty("scroll-padding-top");
    };
  }, []);
  const [programMessage, setProgramMessage] = useState("");
  const [starterAsk, setStarterAsk] = useState(false);
  // Open state of the Arrange "Shape it yourself" panel: from the per-browser Shape_Flag (closed when absent or storage fails).
  // It lives here, not in the Arrange branch, so changing Mode within a page view keeps it.
  const shapeStorage = useMemo(() => {
    try {
      return typeof window === "undefined" ? null : window.localStorage;
    } catch {
      return null;
    }
  }, []);
  const [shapeOpen, setShapeOpen] = useState(() => readShapeFlag(shapeStorage));
  // The user's own toggle: sets state and stores the flag.
  const toggleShape = (open: boolean): void => {
    setShapeOpen(open);
    writeShapeFlag(shapeStorage, open);
  };
  // Programmatic opening (the guide): state only, never writes the flag.
  const openShapeForGuide = (): void => setShapeOpen(true);

  // Bounce: offered only for a cleared record with at least one WAV stem in the Export_Offer.
  const canBounce = hasStems && bounceOffered(record);
  const [bouncing, setBouncing] = useState<BounceWhat | null>(null);
  const bounceLive = useRef({ project, state, recordKey });
  bounceLive.current = { project, state, recordKey };
  const deskIdsRef = useRef<readonly MixTrackId[]>([]);
  // The engine reads the Project's banks for the Pad_Keys and the Pad_Step_Row.
  const setEngineBanks = table.setBanks;
  useEffect(() => {
    if (status === "ready") setEngineBanks(project.banks);
  }, [status, project.banks, setEngineBanks]);
  // song-shelf R10: the Active_Song's Song_Tag goes into every bounced file name (a Draft reads as "Song 1").
  const shelfLive = useRef(shelf);
  shelfLive.current = shelf;
  const activeSongTag = (): string => {
    const s = shelfLive.current;
    const row = s.rows.find((r) => r.id === s.activeId);
    return songTag(row?.name ?? "Song 1", row?.take ?? null, 40);
  };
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
                banks: l.project.banks,
                guests: l.project.guests,
                mix: l.project.mix,
                deskIds: deskIdsRef.current,
              };
            },
            realBounceRunDeps(),
            activeSongTag(),
          ),
    // The record's fields are stable for this table; a new target makes a new run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bouncing],
  );
  const closeBounce = useCallback(() => setBouncing(null), []);
  // the-program R21: "Bounce stems", offered under the same conditions as "Bounce song".
  const [bouncingStems, setBouncingStems] = useState(false);
  const stemRun = useMemo(
    () =>
      !bouncingStems
        ? null
        : createStemBounceRun(
            record,
            () => {
              const l = bounceLive.current;
              const laneRates = new Map<string, number | null>();
              for (const t of l.state.tracks) laneRates.set(t.kind, t.locked && t.lock !== null ? t.lock.rate : null);
              return { scenes: l.project.scenes, song: l.project.song, tempo: l.state.tempo, key: l.recordKey, resolvePatch: l.project.resolvePatch, laneRates, banks: l.project.banks, guests: l.project.guests, mix: l.project.mix, deskIds: deskIdsRef.current };
            },
            realStemBounceRunDeps(),
            activeSongTag(),
            getDryStems,
          ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bouncingStems],
  );
  const closeStems = useCallback(() => setBouncingStems(false), []);
  const bounceButtons = (cls: string) =>
    canBounce ? (
      <>
        <button
          type="button"
          className={cls}
          data-bounce-song
          disabled={project.song.length === 0}
          aria-describedby={project.song.length === 0 ? BOUNCE_HINT_ID : undefined}
          onClick={() => setBouncing({ kind: "song" })}
        >
          Bounce song
        </button>
        <button
          type="button"
          className={cls}
          disabled={project.song.length === 0}
          aria-describedby={project.song.length === 0 ? BOUNCE_HINT_ID : undefined}
          onClick={() => setBouncingStems(true)}
        >
          Bounce stems
        </button>
        {project.song.length === 0 ? (
          <span className="dc-note" id={BOUNCE_HINT_ID}>
            Add a section to the dance card first.
          </span>
        ) : null}
      </>
    ) : undefined;

  // ----- first-visit: Hear it built (R1) -----
  // The one-shot intent is taken once, in an effect (StrictMode runs effects twice; the second take finds nothing).
  const hear = useRef<"none" | "waiting" | "started">("none");
  const [hearGo, setHearGo] = useState(false);
  const [hearTried, setHearTried] = useState(false);
  const [hearMessage, setHearMessage] = useState("");
  useEffect(() => {
    if (recordId === undefined) return;
    const intent = takeHearIntent(recordId);
    if (intent !== null && intent.kind === "play") {
      hear.current = "waiting";
      setModeRaw("arrange");
    }
  }, [recordId]);
  const decoded = status === "ready" && state.tracks.length > 0 && state.tracks.every((t) => t.status !== "loading");
  useEffect(() => {
    if (hear.current !== "waiting" || !decoded) return;
    hear.current = "started";
    // song-shelf R9: Take 1 into an empty shelf, else the next Take as a new song. A song is never replaced.
    const plan = shelf.plan;
    if (plan.kind === "write-take-1") {
      onSummonStarter(); // no confirmation: nothing is stored, and Undo keeps what was there
    } else if (plan.kind === "add-take") {
      const out = writeTakeNow();
      if (!out.ok) setHearMessage(out.reason);
    } else {
      const text = "The shelf is full, so your open song plays. Delete a song to hear a new take.";
      setHearMessage(text);
      say(text);
    }
    setHearGo(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decoded]);
  useEffect(() => {
    if (!hearGo) return;
    setHearGo(false);
    if (project.song.length === 0) {
      setHearMessage("Nothing to play yet. Press Summon a starter.");
      return;
    }
    setHearTried(true);
    startSong();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hearGo, project.song.length]);
  const hearNote = hearMessage !== "" ? hearMessage : hearTried && state.audioError !== null ? "Press Play song to hear it." : "";

  // ----- first-visit: the Seance_Guide (R3) -----
  const guideStorage = useMemo(() => {
    try {
      return typeof window === "undefined" ? null : window.localStorage;
    } catch {
      return null;
    }
  }, []);
  const [guideShown, setGuideShown] = useState(() => hasStems && !guideFlagSet(guideStorage));
  const [guideFocus, setGuideFocus] = useState<"button" | "heading" | null>(null);
  const guideButton = useRef<HTMLButtonElement | null>(null);
  const guideHeading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (guideFocus === "button") guideButton.current?.focus();
    else if (guideFocus === "heading") guideHeading.current?.focus();
    if (guideFocus !== null) setGuideFocus(null);
  }, [guideFocus]);
  const closeGuide = (): void => {
    setGuideShown(false);
    setGuideFlag(guideStorage);
    say("Guide closed");
    setGuideFocus("button");
  };
  const toggleGuide = (): void => {
    if (guideShown) {
      setGuideShown(false);
      return;
    }
    setGuideShown(true);
    setGuideFocus("heading");
  };
  const noSong = project.song.length === 0;
  const guideSteps: GuideStep[] = (["summon", "play", "light", "bounce"] as const).map((id) => ({
    id,
    label: GUIDE_STEP_LABELS[id],
    note: GUIDE_STEP_NOTES[id],
    why:
      id === "play" && noSong
        ? "Play song is available after you summon a starter."
        : id === "light" && noSong
          ? "The Program fills in after you summon a starter."
          : id === "bounce"
            ? !canBounce
              ? "Bounce song is not offered for this record."
              : noSong
                ? "Bounce song is available after you summon a starter."
                : null
            : null,
  }));
  // "summon": the Simple_Arrange starter button while the song has no Section, else the shelf's "Write another take" (R16.5).
  // "light" lives in the Shape panel (R16.2), which the guide opens for the step.
  const GUIDE_TARGETS: Record<GuideStepId, string> = {
    summon: noSong ? "[data-dc-starter]" : "[data-sh-take]",
    play: "[data-play-song]",
    light: ".pg-cell",
    bounce: "[data-bounce-song]",
  };
  const GUIDE_NEEDS_SHAPE: Record<GuideStepId, boolean> = { summon: false, play: false, light: true, bounce: false };
  const onGuideStep = (id: GuideStepId): void => {
    const why = guideSteps.find((s) => s.id === id)?.why ?? null;
    if (why !== null) {
      say(why);
      return;
    }
    if (mode !== "arrange") setMode("arrange");
    if (GUIDE_NEEDS_SHAPE[id] && !shapeOpen) openShapeForGuide();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(GUIDE_TARGETS[id]);
        el?.focus();
        el?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      }),
    );
  };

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
  // ----- pad banks -----
  const currentBank = banksUi.currentBank;
  const [editingPad, setEditingPad] = useState(8);
  const [carrying, setCarrying] = useState(false);
  const emptySaid = useRef(0);
  const refOf = (i: number): PadRef => ({ bank: currentBank.id, pad: i });
  const onPadDown = (i: number): PadResult => {
    const ref = refOf(i);
    const result = table.playPadRef(ref);
    if (!result.ok && result.reason === "empty") {
      const now = Date.now();
      if (now - emptySaid.current >= 1000) {
        emptySaid.current = now;
        say(`Pad ${i + 1} is empty`);
      }
      return result;
    }
    if (recorder.armed()) {
      recorder.hit(ref);
      bump();
    }
    return result;
  };
  const onPadUp = (i: number): void => table.padUp(refOf(i));
  const greyedKinds = useMemo(() => new Set(lanes.filter((l) => l.type === "withheld").map((l) => l.kind)), [lanes]);
  const laneSelection: LaneSelection | null =
    phrase.model.selection !== null && phrase.model.lane !== null
      ? { lane: phrase.model.lane, start: phrase.model.selection.start, end: phrase.model.selection.end }
      : null;
  const fillPad = (i: number, sel: LaneSelection): void => {
    if (greyedKinds.has(sel.lane)) {
      say("That spirit didn\u2019t come through cleanly");
      return;
    }
    if (!(sel.end - sel.start >= MIN_PAD_SLICE)) return;
    const was = currentBank.pads[i] ?? null;
    const next = setPadSlice(currentBank, i, { lane: sel.lane, start: sel.start, end: sel.end });
    banksUi.replaceBank(next, `fill of pad ${i + 1}`);
    setEditingPad(i);
    const name = laneLabel(sel.lane) ?? sel.lane;
    say(`Pad ${i + 1} ${was === null ? "filled" : "replaced"} from ${name} ${sel.start.toFixed(2)} to ${sel.end.toFixed(2)} seconds`);
  };
  const padPeaks = useMemo(
    () =>
      currentBank.pads.map((p) => {
        if (p === null) return null;
        const b = p.slice.record === undefined ? buffers.get(p.slice.lane) : (guestsRt.cache.get(p.slice.record, p.slice.lane) ?? undefined);
        if (b === undefined) return null;
        const from = Math.max(0, Math.floor(p.slice.start * b.sampleRate));
        const to = Math.max(from, Math.min(b.length, Math.ceil(p.slice.end * b.sampleRate)));
        return peaksOf(b.getChannelData(0).subarray(from, to), 12);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentBank, buffers.size, guestsRt.version],
  );
  // ----- chop -----
  const chop = useChop({
    phrase: laneSelection,
    buffer: (lane) => buffers.get(lane),
    beats: (lane) => engineTracks.find((tr) => tr.kind === lane)?.beats ?? engineTracks.find((tr) => tr.beats !== undefined)?.beats ?? [],
  });
  const [chopFrom, setChopFrom] = useState(0);
  const [chopMessage, setChopMessage] = useState("");
  const chopSay = (text: string): void => {
    setChopMessage(text);
    say(text);
  };
  const onChopFill = (slices: readonly ChopSlice[], lane: string): void => {
    const r = fillBankFrom(currentBank, chopFrom, slices, lane);
    banksUi.replaceBank(r.bank, `fill of bank ${bankLetter(banksUi.current)}`);
    chopSay(
      `Filled bank ${bankLetter(banksUi.current)} from pad ${chopFrom + 1} with ${r.written} slices` +
        (r.replaced > 0 ? `, replacing ${r.replaced}` : "") +
        (r.leftOut > 0 ? `. ${r.leftOut} did not fit.` : ""),
    );
  };
  const onChopNewBank = (slices: readonly ChopSlice[], lane: string): void => {
    const name = `${laneLabel(lane) ?? lane} chops`.slice(0, 24).trim();
    const id = banksUi.appendBank((newId) => fillBankFrom(emptyBank(newId, name), 0, slices, lane).bank, "new bank");
    if (id !== null) chopSay(`Added bank ${bankLetter(project.banks.length)}, ${name}, with ${Math.min(16, slices.length)} slices`);
  };
  // guest-spirits R4: a borrowed stretch fills a new bank, or the empty pads from the chosen one.
  const onBorrowFill = (req: GuestFillRequest): string | null => {
    const g = { id: req.detail.id, title: req.detail.title, artist: req.detail.artist };
    const spirit = ribbonLabel(req.kind) ?? req.kind;
    const short = guestShortTitle(g.title);
    let text: string;
    if (req.mode === "new-bank") {
      const made = fillBankFrom(emptyBank("b0", short), 0, req.slices, req.kind, { record: g.id, label: (i) => guestPadLabel(spirit, i + 1) });
      const id = banksUi.appendBank(
        (newId) => ({ ...fillBankFrom(emptyBank(newId, short), 0, req.slices, req.kind, { record: g.id, label: (i) => guestPadLabel(spirit, i + 1) }).bank }),
        "borrowed bank",
      );
      if (id === null) return null;
      text = `Borrowed the ${spirit} of ${short} into bank ${bankLetter(project.banks.length)} with ${made.written} slices` + (made.leftOut > 0 ? `. ${made.leftOut} did not fit.` : "");
    } else {
      const r = fillEmptyFrom(currentBank, req.first, req.slices, { record: g.id, kind: req.kind, spiritName: spirit });
      if (r.written === 0) return null;
      banksUi.replaceBank(r.bank, "borrowed fill");
      text = `Borrowed the ${spirit} of ${short} into bank ${bankLetter(banksUi.current)} with ${r.written} slices` + (r.leftOut > 0 ? `. ${r.leftOut} did not fit.` : "");
    }
    project.setGuests((prev) => upsertGuestEntry(prev, g, req.kind));
    guestsRt.remember(req.detail);
    say(text);
    return text;
  };
  const guestHints = useMemo(
    () =>
      usedGuestIds([currentBank]).map((id) => {
        const g = project.guests.find((e) => e.id === id);
        const d = guestsRt.detailOf(id);
        const kind = usedGuestKinds([currentBank], id)[0];
        const s = d?.stems?.find((x) => x.kind === kind);
        return guestHintLine(guestShortTitle(g?.title ?? "A borrowed record"), s?.musicalKey, s?.tempoBpm);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentBank, project.guests, guestsRt.version],
  );
  const onPadSetting = <K extends keyof PadSettings>(key: K, value: PadSettings[K]): void => {
    banksUi.replaceBank(setPadSetting(currentBank, editingPad, key, value), `change of pad ${editingPad + 1}`);
  };
  const onPadTimes = (start: number, end: number): string | null => {
    const pad = currentBank.pads[editingPad] ?? null;
    if (pad === null) return null;
    const own = pad.slice.record === undefined ? buffers.get(pad.slice.lane) : guestsRt.cache.get(pad.slice.record, pad.slice.lane);
    const len = own?.duration ?? Number.POSITIVE_INFINITY;
    if (!(end - start >= MIN_PAD_SLICE)) return "A pad slice must be at least 10 ms long.";
    if (start < 0 || end > len) return "That is outside the lane.";
    banksUi.replaceBank(setPad(currentBank, editingPad, { ...pad, slice: { ...pad.slice, start, end } }), `change of pad ${editingPad + 1}`);
    return null;
  };
  const onPadLabel = (label: string): string | null => {
    const pad = currentBank.pads[editingPad] ?? null;
    const l = label.trim();
    if (pad === null) return null;
    if (!validLabel(l)) return `A pad label is 1 to ${MAX_PAD_LABEL} characters.`;
    banksUi.replaceBank(setPad(currentBank, editingPad, { ...pad, label: l }), `rename of pad ${editingPad + 1}`);
    return null;
  };
  // What the starter measures on the decoded Lanes (R7.3): length and RMS level.
  const starterLanes = (): StarterLaneInput[] => {
    const out: StarterLaneInput[] = [];
    for (const l of lanes) {
      const b = buffers.get(l.kind);
      if (b === undefined) continue;
      const data = b.getChannelData(0);
      let sum = 0;
      const stride = Math.max(1, Math.floor(data.length / 200000));
      let n = 0;
      for (let i = 0; i < data.length; i += stride) {
        const v = data[i] ?? 0;
        sum += v * v;
        n++;
      }
      // R7.1, R7.4: transient slices over the phrase (or the first 10 s); none found falls back to equal slices.
      const slices = findOnsets(data, b.sampleRate, starterStretch(phrase.model.selection));
      const beats = engineTracks.find((tr) => tr.kind === l.kind)?.beats;
      const hasBeats = beats !== undefined && beats.length >= 2;
      out.push({
        kind: l.kind,
        greyed: l.type === "withheld",
        durationSeconds: b.duration,
        rms: n > 0 ? Math.sqrt(sum / n) : 0,
        slices,
        ...(hasBeats ? { beats, energies: measureLoudness(b, beats).energies } : {}),
      });
    }
    return out;
  };
  const onSetPadStep = (step: number, pad: PadRef | null): void => {
    const next = [...rowRef.current];
    next[step] = pad;
    rowRef.current = next;
    scenes.setPadSteps(next);
  };

  // ----- the Program -----
  const programCtx: ProgramContext = programContextOf(project, lanes);
  const programTracks = tracksOf(programCtx);
  const partEngine = (slot: number): string | null => {
    for (const s of project.scenes) {
      const p = s?.parts[slot];
      if (p !== undefined) return project.resolvePatch(p.patchId)?.engine ?? null;
    }
    return null;
  };
  const mixDesk = useDesk({
    project,
    scenes,
    table,
    rows: programTracks,
    guests: project.guests,
  });
  deskIdsRef.current = mixDesk.ids;
  const deskNeverPlays = useMemo(() => {
    const out = new Set<MixTrackId>();
    if (mode !== "arrange") return out;
    const events = scheduleSong(project.song, project.scenes, state.tempo, { banks: project.banks, key: recordKey, voiceLane }).events;
    const unavailable = new Set(project.guests.filter((g) => guestsRt.statusOf(g.id) === "unavailable").map((g) => g.id));
    for (const id of mixDesk.ids) if (stripNeverPlays(project.song, programCtx, events, id, unavailable)) out.add(id);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, project.song, project.scenes, project.banks, project.guests, state.tempo, recordKey, voiceLane, mixDesk.ids, guestsRt.version]);
  const deskGreyed = new Set<MixTrackId>(programTracks.filter((r) => r.greyed).map((r) => r.id));
  const deskGlow = (id: MixTrackId): string => {
    if (id.startsWith("guest:")) {
      const g = project.guests.find((e) => `guest:${e.id}` === id);
      const kind = g?.stems[0];
      return kind === undefined ? "glow-voice" : glowToken(kind);
    }
    const row = programTracks.find((r) => r.id === id);
    if (row === undefined) return "line-strong";
    return trackGlow(row, glowToken, row.kind === "part" ? partEngine(Number(row.id.slice(5))) : null);
  };
  const sectionIndex = Math.min(Math.max(selectedSection, 0), Math.max(project.song.length - 1, 0));
  const addProgramSection = (): void => {
    const slot = project.scenes[scenes.selected] ?? null;
    const bars = slot === null || isEmptyScene(slot) ? 1 : sceneLengthBars(slot);
    const r = addSection(project.song, scenes.selected, bars);
    if (!r.ok) {
      setProgramMessage(songRefusalText(r.reason));
      return;
    }
    setProgramMessage("");
    project.setSong(r.song);
    setSelectedSection(r.song.length - 1);
    say(`Added ${SCENE_LETTERS[scenes.selected] ?? "?"}. ${r.song.length} sections.`);
  };
  const askProgramStarter = (): void => {
    if (hasContent) setStarterAsk(true);
    else onSummonStarter();
  };

  // The nudge buttons send the same event as the arrow keys on a lane, sized to the lane that holds the phrase.
  const nudgePhrase = (mode: "move" | "end", delta: number): void => {
    const lane = phrase.model.lane;
    const duration = lane === null ? 0 : (buffers.get(lane)?.duration ?? 0);
    if (duration > 0) phrase.dispatch({ type: "nudge", mode, delta, duration });
  };

  return (
    <article className="st-ready" data-mode={mode} aria-labelledby="st-title" onPointerDownCapture={prime} onKeyDownCapture={prime}>
      <Lamp />
      <div className="st-heading-row">
        <h1 className="st-title" id="st-title">
          Séance<span className="st-sr-only"> table</span>
        </h1>
        <p className="st-record-line">
          {record.title} · {record.artist} · {record.year}
        </p>
        {hasStems ? (
          <button type="button" className="pb-btn st-guide-btn" ref={guideButton} aria-expanded={guideShown} onClick={toggleGuide}>
            Guide
          </button>
        ) : null}
        {hasStems ? <ModeBar mode={mode} onMode={setMode} /> : null}
        {hasStems && mode !== "arrange" ? <ActiveSongName name={shelf.rows.find((r) => r.id === shelf.activeId)?.name ?? "Song 1"} /> : null}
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

      {hasStems && guideShown ? <SeanceGuide ref={guideHeading} steps={guideSteps} onStep={onGuideStep} onGotIt={closeGuide} /> : null}
      {hasStems && mode === "play" ? (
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
      {bouncingStems && stemRun !== null ? (
        <BounceDialog
          target="song stems"
          start={stemRun.start}
          deliver={stemRun.deliver}
          report={stemRun.report}
          describe={stemRun.describe}
          offerDry
          onClose={closeStems}
          announce={say}
        />
      ) : null}
      {borrowing ? (
        <Suspense fallback={null}>
          <GuestPicker
            hostId={recordId ?? ""}
            guests={project.guests}
            banks={project.banks}
            currentBank={banksUi.current}
            runtime={guestsRt}
            onFill={onBorrowFill}
            previewPad={table.previewPad}
            onClose={() => {
              setBorrowing(false);
              setTimeout(() => borrowRef.current?.focus(), 0);
            }}
          />
        </Suspense>
      ) : null}
      {bouncing !== null && bounceRun !== null ? (
        <BounceDialog
          target={targetLabel(bouncing)}
          start={bounceRun.start}
          deliver={bounceRun.deliver}
          report={bounceRun.report}
          describe={bounceRun.describe}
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

      {hasStems && mode === "arrange" ? (
        <div className="st-arrange">
          <SongShelf
            rows={shelf.rows}
            activeId={shelf.activeId}
            isFull={shelf.isFull}
            status={shelf.status}
            canUndo={shelf.canUndo}
            undoName={shelf.undoName}
            {...shelfHandlers}
          />
          {/* Simple_Arrange: one primary button. "Summon a starter" only while the song has no Section, then "Play song" (or "Stop"). */}
          <div className="st-arrange-primary">
            {songState.playing ? (
              <button ref={playSongRef} type="button" className="pb-btn cp-primary" onClick={songPlayer.stopSong}>
                Stop
              </button>
            ) : project.song.length === 0 ? (
              <button ref={playSongRef} type="button" className="pb-btn cp-primary" data-dc-starter onClick={askProgramStarter}>
                Summon a starter
              </button>
            ) : (
              <button ref={playSongRef} type="button" className="pb-btn cp-primary" data-play-song onClick={() => startSong()}>
                Play song
              </button>
            )}
          </div>
          <ShareControl projectText={() => shareProjectText(projectWithLiveTempo(project.currentProject(), state.tempo))} api={api} announce={say} />
          {hearNote !== "" ? (
            <p className="st-quiet" role="status">
              {hearNote}
            </p>
          ) : null}
          {starterAsk ? (
            <StarterConfirm
              onReplace={() => {
                setStarterAsk(false);
                onSummonStarter();
              }}
              onCancel={() => setStarterAsk(false)}
            />
          ) : null}
          {/* The Simple_Arrange primary button above is the only starter control; Program gets no starter handler in the panel. */}
          <ShapePanel open={shapeOpen} onToggle={toggleShape}>
          <FormBar
            song={project.song}
            scenes={project.scenes}
            selectedScene={scenes.selected}
            onApply={(next, firstNew, form) => {
              scenes.keepSongUndo(`${FORM_LABEL[form]} form`);
              project.setSong(next);
              setSelectedSection(firstNew);
            }}
            announce={say}
            canUndo={scenes.canUndo}
            undoLabel={scenes.undoLabel}
            onUndo={scenes.onUndo}
          />
          {recordKey === null ? <p className="st-quiet">{NO_KEY_NOTE}</p> : null}
          <Program
            transitionCell={(i) => (
              <TransitionCell song={project.song} index={i} voiceLane={voiceLane} onSongChange={project.setSong} announce={say} />
            )}
            chordCell={(i) => {
              const s = project.song[i];
              if (s === undefined) return null;
              return (
                <ChordCells
                  section={s}
                  index={i}
                  recordKey={recordKey}
                  first={i === 0}
                  onSet={(bar, chord) => {
                    project.setSong(project.song.map((x, j) => (j === i ? { ...x, chords: setChord(x.chords, x.bars, bar, chord) } : x)));
                    say(`Section ${i + 1}, bar ${bar + 1}: ${chordLabel(chord, recordKey).name}`);
                  }}
                />
              );
            }}
            song={project.song}
            ctx={programCtx}
            tracks={programTracks}
            glowOf={(row) => trackGlow(row, glowToken, row.kind === "part" ? partEngine(Number(row.id.slice(5))) : null)}
            selected={sectionIndex}
            onSelect={setSelectedSection}
            onSongChange={project.setSong}
            announce={say}
            playerState={songState}
            beatPosition={table.beatPosition}
            onAddSection={addProgramSection}
            message={programMessage}
            headerSlot={
              <>
                {bounceButtons("pb-btn")}
                <VaryRepeats variations={variations} />
              </>
            }
          />
          {project.song.length > 0 ? (
            <SectionEditor
              song={project.song}
              index={sectionIndex}
              slots={project.scenes}
              banks={project.banks}
              loopSection={songState.loopSection}
              onSongChange={project.setSong}
              onSelect={setSelectedSection}
              onPlayFrom={(i) => startSong(i)}
              onLoopSection={songPlayer.setLoopSection}
              announce={say}
            />
          ) : null}
          <MixPanel
            desk={mixDesk}
            glowOf={deskGlow}
            greyed={deskGreyed}
            neverPlays={deskNeverPlays}
            watchDesk={table.watchDesk}
            setMetersRunning={table.setMetersRunning}
            clearOver={table.clearOver}
            playing={state.playing}
          />
          </ShapePanel>
        </div>
      ) : null}

      <div className="st-lanes-area">        {status === "failed" ? (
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
                    onCarry={setCarrying}
                    onDropOnPad={(i) => {
                      if (laneSelection !== null) fillPad(i, laneSelection);
                    }}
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

      {hasStems && mode === "play" ? <VariationPanel variations={variations} /> : null}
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
          {laneSelection !== null ? (
            <button
              type="button"
              className="pb-btn st-drag-slice"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(SLICE_DRAG_TYPE, JSON.stringify(laneSelection));
                e.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => fillPad(editingPad, laneSelection)}
            >
              Drag the selection onto a pad, or put it on pad {editingPad + 1}
            </button>
          ) : null}
          <PadBankPanel
            banks={project.banks}
            current={banksUi.current}
            mapped={ready && mode !== "listen"}
            onSelectBank={banksUi.select}
            onAddBank={banksUi.add}
            onRenameBank={banksUi.rename}
            onDuplicateBank={banksUi.duplicate}
            onDeleteBank={banksUi.remove}
            canUndo={banksUi.undo !== null}
            undoLabel={banksUi.undo?.label}
            onUndo={banksUi.runUndo}
            onPadDown={onPadDown}
            onPadUp={onPadUp}
            peaks={padPeaks}
            editing={editingPad}
            onEdit={setEditingPad}
            onDropSlice={fillPad}
            carrying={carrying}
            onBorrow={canBounce ? () => setBorrowing(true) : undefined}
            borrowRef={borrowRef}
            guestOf={guestOf}
            guestStatus={guestStatus}
            hostHint={guestHints.length > 0 ? `This record: ${musicalKey === undefined ? "key unknown" : `key ${musicalKey}`}, ${Math.round(state.tempo)} BPM` : undefined}
            guestHints={guestHints}
            laneName={(k) => laneLabel(k) ?? k}
            message={banksUi.message}
            chop={
              <ChopPanel
                chop={chop}
                lanes={lanes.filter((l) => l.kind !== "original" || l.type !== "withheld").map((l) => ({ kind: l.kind, label: l.label, greyed: l.type === "withheld" }))}
                buffer={(k) => buffers.get(k)}
                banks={project.banks}
                currentBank={banksUi.current}
                fillFrom={chopFrom}
                onFillFrom={setChopFrom}
                onFill={onChopFill}
                onAddBank={onChopNewBank}
                onPreview={(sl, lane) =>
                  table.previewPad({ slice: { lane, start: sl.start, end: sl.end }, settings: defaultPadSettings(), label: "slice" })
                }
                message={chopMessage}
              />
            }
            editor={
              <PadEditor
                bank={currentBank}
                bankIndex={banksUi.current}
                index={editingPad}
                laneName={(k, rec) => (rec === undefined ? (laneLabel(k) ?? k) : `${ribbonLabel(k) ?? k} of ${guestOf(rec)?.title ?? "a borrowed record"}`)}
                laneLength={(k, rec) => (rec === undefined ? buffers.get(k)?.duration : guestsRt.cache.get(rec, k)?.duration) ?? 0}
                selection={laneSelection}
                onSetting={onPadSetting}
                onSliceTimes={onPadTimes}
                onLabel={onPadLabel}
                onFill={() => {
                  if (laneSelection !== null) fillPad(editingPad, laneSelection);
                }}
                onClear={() => {
                  banksUi.replaceBank(clearPad(currentBank, editingPad), `clear of pad ${editingPad + 1}`);
                  say(`Pad ${editingPad + 1} of bank ${bankLetter(banksUi.current)} cleared`);
                }}
                onPreview={() => {
                  const pad = currentBank.pads[editingPad] ?? null;
                  if (pad !== null) table.previewPad(pad);
                }}
              />
            }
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
            banks={project.banks}
            currentBank={banksUi.current}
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
            onSelectPart={(i) => {
              // R23.3: selecting a part again drops the user's octave moves and reopens on its notes.
              setOctaves((o) => {
                const next = { ...o };
                delete next[i];
                return next;
              });
              setSelectedPart(i);
            }}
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
            bounceSlot={mode === "play" ? bounceButtons("dc-btn") : undefined}
          />
        </div>
      </section>
    </article>
  );
}
