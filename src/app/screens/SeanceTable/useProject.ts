// The Project model for the séance table: Scenes, Song, tempo, selected Scene and the Patch library.
// Loads the saved Project for the record, autosaves 500 ms after the last change and on unmount.
// The Store is injected so tests can fake it. Give the hook a `key` of the record id to switch records.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { DeskMix } from "../../audio/deskModel";
import { DEFAULT_ENDS } from "../../audio/songEnds";
import type { Ending, Intro } from "../../audio/songEnds";
import { libraryOf } from "../../audio/patchLibrary";
import type { LibraryEntry } from "../../audio/patchLibrary";
import type { Patch } from "../../audio/patchSchema";
import { PROJECT_FORMAT, PROJECT_SCHEMA_VERSION } from "../../audio/projectSchema";
import type { ProjectFile } from "../../audio/projectSchema";
import type { SceneSlot } from "../../audio/sceneModel";
import type { Song } from "../../audio/songTimeline";
import type { PadBank } from "../../audio/padBank";
import { barsOf } from "../../audio/shelf";
import { pruneUnusedGuests } from "../../audio/guestEntry";
import type { GuestEntry } from "../../audio/guestEntry";
import { clampTempo, embedUsed, initialProject, resolverFor, restore } from "../../lib/projectState";
import type { Store } from "../../lib/store";
import { say } from "../../components/Announcer.js";

export const SAVE_FAILED_MESSAGE =
  "Your work could not be saved in this browser; it is kept while this page is open.";

export interface UseProjectOptions {
  recordId: string;
  store: Store;
  debounceMs?: number;
  /** Tempo for a fresh Project (the record's own tempo, when known). */
  defaultTempo?: number;
  /**
   * The Shelf_Song this Project belongs to. A string saves through `saveSong`; `null` is a Draft that saves
   * nothing until its first change (then `shelf.onDraftChange` is called); `undefined` keeps the old
   * single-Project save.
   */
  songId?: string | null;
  /** Clock for the edited time; injected for tests. */
  now?: () => number;
  shelf?: {
    /** After a successful save of a Shelf_Song: its Bar count and the save time. */
    onSaved(bars: number, at: number): void;
    /** A Draft changed for the first time; the callback may create the Shelf_Song. */
    onDraftChange(file: ProjectFile): void;
  };
}

export interface ReplaceOptions {
  /** False: the replacement is not a change, so nothing is saved and the edited time stays. Default true. */
  save?: boolean;
}

export interface UseProject {
  scenes: readonly SceneSlot[];
  setScenes: Dispatch<SetStateAction<readonly SceneSlot[]>>;
  /**
   * song-shelf: sets the Scenes without counting it as a change, for the table's own snapshot before any user
   * input. A Draft is then not stored and a Shelf_Song's edited time stays. A change to anything else in the
   * same render still counts.
   */
  setScenesQuietly?: Dispatch<SetStateAction<readonly SceneSlot[]>>;
  song: Song;
  setSong: Dispatch<SetStateAction<Song>>;
  /** the-program R5.5: the Project's Pad_Banks (always at least one). */
  banks: readonly PadBank[];
  setBanks: Dispatch<SetStateAction<readonly PadBank[]>>;
  /** guest-spirits R9: the records the Project's Pads borrow from. */
  guests: readonly GuestEntry[];
  setGuests: Dispatch<SetStateAction<readonly GuestEntry[]>>;
  /**
   * mixing-desk R9: the Mix of the Active_Song. Setting it is a change like any other: it autosaves once through
   * the Store path. Strips for Tracks the Project no longer has stay here (so Undo can bring a Track back with its
   * strip) and are dropped from the saved copy by `dropDanglingRefs`.
   */
  mix: DeskMix;
  setMix: Dispatch<SetStateAction<DeskMix>>;
  /** song-endings R12: the Intro and the Ending of the Active_Song. Setting either is a change like any other. */
  intro: Intro;
  setIntro: Dispatch<SetStateAction<Intro>>;
  ending: Ending;
  setEnding: Dispatch<SetStateAction<Ending>>;
  tempo: number;
  setTempo: Dispatch<SetStateAction<number>>;
  /** Counts every eplaceProject (an import or a song switch), so a one-level Undo of the old song can be dropped. */
  loadId: number;
  selectedScene: number;
  setSelectedScene: Dispatch<SetStateAction<number>>;
  /** Factory_Presets first, then the user's Patches. */
  library: readonly LibraryEntry[];
  /** The user's Patches only; set this to change the library. */
  userLibrary: readonly LibraryEntry[];
  setUserLibrary: Dispatch<SetStateAction<readonly LibraryEntry[]>>;
  saveFailed: boolean;
  setAsideNotice: boolean;
  resolvePatch: (id: string) => Patch | null;
  /** The Project as it would be saved now, with embedded Patches. */
  currentProject: () => ProjectFile;
  /**
   * Replaces the whole Project (Scenes, Song, tempo, embedded Patches) with an accepted import and stores
   * its merged Patch library. Call only after any confirmation. The first Scene becomes the selected one.
   */
  replaceProject: (result: { project: ProjectFile; library: readonly LibraryEntry[] }, options?: ReplaceOptions) => void;
  /** Saves a pending change now. Call before switching Shelf_Song. */
  flush: () => void;
}

interface Loaded {
  scenes: readonly SceneSlot[];
  song: Song;
  banks: readonly PadBank[];
  guests: readonly GuestEntry[];
  mix: DeskMix;
  intro: Intro;
  ending: Ending;
  tempo: number;
  userLibrary: readonly LibraryEntry[];
  setAside: boolean;
  libraryChanged: boolean;
}

function load(
  recordId: string,
  store: Store,
  defaultTempo: number,
  songId: string | null | undefined,
): Loaded {
  const savedLibrary = store.loadPatchLibrary();
  const { project, setAside } =
    songId === undefined
      ? store.loadProject(recordId)
      : songId === null
        ? { project: null, setAside: false }
        : store.loadSong(recordId, songId);
  if (project === null) {
    const fresh = initialProject(recordId, defaultTempo);
    return {
      scenes: fresh.scenes,
      song: fresh.song,
      banks: fresh.banks,
      guests: fresh.guests,
      mix: fresh.mix,
      intro: fresh.intro,
      ending: fresh.ending,
      tempo: fresh.tempo,
      userLibrary: savedLibrary,
      setAside,
      libraryChanged: false,
    };
  }
  const r = restore(project, savedLibrary);
  return {
    scenes: r.project.scenes,
    song: r.project.song,
    banks: r.project.banks,
    guests: r.project.guests,
    mix: r.project.mix,
    intro: r.project.intro,
    ending: r.project.ending,
    tempo: r.project.tempo,
    userLibrary: r.library,
    setAside,
    libraryChanged: r.library.length !== savedLibrary.length,
  };
}

export function useProject({
  recordId,
  store,
  debounceMs = 500,
  defaultTempo = 90,
  songId,
  now = Date.now,
  shelf,
}: UseProjectOptions): UseProject {
  const [loaded] = useState<Loaded>(() => load(recordId, store, defaultTempo, songId));
  const [scenes, setScenes] = useState<readonly SceneSlot[]>(loaded.scenes);
  const [song, setSong] = useState<Song>(loaded.song);
  const [banks, setBanks] = useState<readonly PadBank[]>(loaded.banks);
  const [guests, setGuests] = useState<readonly GuestEntry[]>(loaded.guests);
  const [mix, setMix] = useState<DeskMix>(loaded.mix);
  const [intro, setIntro] = useState<Intro>(loaded.intro);
  const [ending, setEnding] = useState<Ending>(loaded.ending);
  const [tempo, setTempo] = useState<number>(loaded.tempo);
  const [selectedScene, setSelectedScene] = useState<number>(0);
  const [loadId, setLoadId] = useState(0);
  const [userLibrary, setUserLibrary] = useState<readonly LibraryEntry[]>(loaded.userLibrary);
  const [projectFailed, setProjectFailed] = useState(false);
  const [libraryFailed, setLibraryFailed] = useState(false);

  const library = useMemo(() => libraryOf(userLibrary), [userLibrary]);

  // A save failure is announced once, when it starts; the on-screen note is not a live region.
  const saveFailed = projectFailed || libraryFailed;
  const wasFailed = useRef(false);
  useEffect(() => {
    if (saveFailed && !wasFailed.current) say(SAVE_FAILED_MESSAGE);
    wasFailed.current = saveFailed;
  }, [saveFailed]);

  const latest = useRef({ scenes, song, banks, guests, mix, intro, ending, tempo, library, userLibrary });
  latest.current = { scenes, song, banks, guests, mix, intro, ending, tempo, library, userLibrary };
  const storeRef = useRef(store);
  storeRef.current = store;
  const target = useRef({ songId, now, shelf });
  target.current = { songId, now, shelf };
  // Set by replaceProject({ save: false }); the next change effect is then not a user edit.
  const skipNext = useRef(false);

  // The embedded copies from the last build: a Patch deleted from the library while a part still uses it
  // stays playable (and saved) from its copy here.
  const embedded = useRef<ProjectFile["patches"]>([]);

  const build = useCallback((): ProjectFile => {
    const l = latest.current;
    const base: ProjectFile = {
      format: PROJECT_FORMAT,
      schemaVersion: PROJECT_SCHEMA_VERSION,
      recordId,
      tempo: clampTempo(l.tempo),
      banks: [...l.banks],
      scenes: [...l.scenes],
      song: [...l.song],
      patches: embedded.current,
      guests: [...pruneUnusedGuests(l.guests, l.banks)],
      mix: l.mix,
      intro: l.intro,
      ending: l.ending,
    };
    const built = embedUsed(base, l.library);
    embedded.current = built.patches;
    return built;
  }, [recordId]);
  // Refresh the copies on every render, while the library still holds what the parts use.
  build();

  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback((): void => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (!dirty.current) return;
    dirty.current = false;
    const { songId: id, now: clock, shelf: hooks } = target.current;
    if (id === undefined) {
      const result = storeRef.current.saveProject(recordId, build());
      setProjectFailed(result === "failed");
      return;
    }
    if (id === null) {
      // A Draft: nothing is saved until its first change, which lets the shelf create the song.
      hooks?.onDraftChange(build());
      return;
    }
    const file = build();
    const result = storeRef.current.saveSong(recordId, id, file);
    setProjectFailed(result === "failed");
    if (result === "ok") hooks?.onSaved(barsOf(file.song), clock());
  }, [recordId, build]);

  // The Scenes last set by setScenesQuietly, and the values the change effect last saw.
  const quietScenes = useRef<readonly SceneSlot[] | null>(null);
  const setScenesQuietly = useCallback((update: SetStateAction<readonly SceneSlot[]>): void => {
    setScenes((prev) => {
      const next = typeof update === "function" ? update(prev) : update;
      quietScenes.current = next;
      return next;
    });
  }, []);
  const seen = useRef({ scenes, song, banks, guests, mix, intro, ending, tempo, userLibrary });

  // Autosave: 500 ms after the last change to Scenes, Song, tempo or the Patches in use.
  const firstRun = useRef(true);
  useEffect(() => {
    const before = seen.current;
    seen.current = { scenes, song, banks, guests, mix, intro, ending, tempo, userLibrary };
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (skipNext.current) {
      skipNext.current = false;
      return;
    }
    const onlyQuietScenes =
      scenes === quietScenes.current &&
      song === before.song &&
      banks === before.banks &&
      guests === before.guests &&
      mix === before.mix &&
      intro === before.intro &&
      ending === before.ending &&
      tempo === before.tempo &&
      userLibrary === before.userLibrary;
    // Nothing differs (a re-run of the effect, as React's development double-invoke does): not a change either.
    const unchanged = scenes === before.scenes && song === before.song && banks === before.banks && guests === before.guests && mix === before.mix && intro === before.intro && ending === before.ending && tempo === before.tempo && userLibrary === before.userLibrary;
    if (onlyQuietScenes || unchanged) return;
    dirty.current = true;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(flush, debounceMs);
  }, [scenes, song, banks, guests, mix, intro, ending, tempo, userLibrary, debounceMs, flush]);

  // Save at once when the table is left. State setters after unmount are harmless no-ops.
  useEffect(() => flush, [flush]);

  // The Patch library saves when it changes (and once at load if restoring added Patches).
  const libraryFirst = useRef(true);
  useEffect(() => {
    if (libraryFirst.current) {
      libraryFirst.current = false;
      if (!loaded.libraryChanged) return;
    }
    const result = storeRef.current.savePatchLibrary(userLibrary);
    setLibraryFailed(result === "failed");
  }, [userLibrary, loaded.libraryChanged]);

  const resolvePatch = useCallback(
    (id: string): Patch | null => resolverFor(build(), library)(id),
    [build, library],
  );

  const replaceProject = useCallback(
    (result: { project: ProjectFile; library: readonly LibraryEntry[] }, options?: ReplaceOptions): void => {
      const p = result.project;
      embedded.current = p.patches;
      if (options?.save === false) skipNext.current = true;
      setScenes([...p.scenes]);
      setSong([...p.song]);
      setBanks([...p.banks]);
      setGuests([...p.guests]);
      setMix(p.mix);
      setIntro(p.intro ?? DEFAULT_ENDS.intro);
      setEnding(p.ending ?? DEFAULT_ENDS.ending);
      setLoadId((n) => n + 1);
      setTempo(clampTempo(p.tempo));
      setSelectedScene(0);
      setUserLibrary([...result.library]);
    },
    [],
  );

  return {
    replaceProject,
    flush,
    scenes,
    setScenes,
    setScenesQuietly,
    song,
    setSong,
    banks,
    setBanks,
    guests,
    setGuests,
    mix,
    setMix,
    intro,
    setIntro,
    ending,
    setEnding,
    loadId,
    tempo,
    setTempo,
    selectedScene,
    setSelectedScene,
    library,
    userLibrary,
    setUserLibrary,
    saveFailed,
    setAsideNotice: loaded.setAside,
    resolvePatch,
    currentProject: build,
  };
}
