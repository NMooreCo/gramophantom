// The Project model for the séance table: Scenes, Song, tempo, selected Scene and the Patch library.
// Loads the saved Project for the record, autosaves 500 ms after the last change and on unmount.
// The Store is injected so tests can fake it. Give the hook a `key` of the record id to switch records.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { libraryOf } from "../../audio/patchLibrary";
import type { LibraryEntry } from "../../audio/patchLibrary";
import type { Patch } from "../../audio/patchSchema";
import { PROJECT_FORMAT, PROJECT_SCHEMA_VERSION } from "../../audio/projectSchema";
import type { ProjectFile } from "../../audio/projectSchema";
import type { SceneSlot } from "../../audio/sceneModel";
import type { Song } from "../../audio/songTimeline";
import type { PadBank } from "../../audio/padBank";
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
}

export interface UseProject {
  scenes: readonly SceneSlot[];
  setScenes: Dispatch<SetStateAction<readonly SceneSlot[]>>;
  song: Song;
  setSong: Dispatch<SetStateAction<Song>>;
  /** the-program R5.5: the Project's Pad_Banks (always at least one). */
  banks: readonly PadBank[];
  setBanks: Dispatch<SetStateAction<readonly PadBank[]>>;
  /** guest-spirits R9: the records the Project's Pads borrow from. */
  guests: readonly GuestEntry[];
  setGuests: Dispatch<SetStateAction<readonly GuestEntry[]>>;
  tempo: number;
  setTempo: Dispatch<SetStateAction<number>>;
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
  replaceProject: (result: { project: ProjectFile; library: readonly LibraryEntry[] }) => void;
}

interface Loaded {
  scenes: readonly SceneSlot[];
  song: Song;
  banks: readonly PadBank[];
  guests: readonly GuestEntry[];
  tempo: number;
  userLibrary: readonly LibraryEntry[];
  setAside: boolean;
  libraryChanged: boolean;
}

function load(recordId: string, store: Store, defaultTempo: number): Loaded {
  const savedLibrary = store.loadPatchLibrary();
  const { project, setAside } = store.loadProject(recordId);
  if (project === null) {
    const fresh = initialProject(recordId, defaultTempo);
    return {
      scenes: fresh.scenes,
      song: fresh.song,
      banks: fresh.banks,
      guests: fresh.guests,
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
    tempo: r.project.tempo,
    userLibrary: r.library,
    setAside,
    libraryChanged: r.library.length !== savedLibrary.length,
  };
}

export function useProject({ recordId, store, debounceMs = 500, defaultTempo = 90 }: UseProjectOptions): UseProject {
  const [loaded] = useState<Loaded>(() => load(recordId, store, defaultTempo));
  const [scenes, setScenes] = useState<readonly SceneSlot[]>(loaded.scenes);
  const [song, setSong] = useState<Song>(loaded.song);
  const [banks, setBanks] = useState<readonly PadBank[]>(loaded.banks);
  const [guests, setGuests] = useState<readonly GuestEntry[]>(loaded.guests);
  const [tempo, setTempo] = useState<number>(loaded.tempo);
  const [selectedScene, setSelectedScene] = useState<number>(0);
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

  const latest = useRef({ scenes, song, banks, guests, tempo, library, userLibrary });
  latest.current = { scenes, song, banks, guests, tempo, library, userLibrary };
  const storeRef = useRef(store);
  storeRef.current = store;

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
    const result = storeRef.current.saveProject(recordId, build());
    setProjectFailed(result === "failed");
  }, [recordId, build]);

  // Autosave: 500 ms after the last change to Scenes, Song, tempo or the Patches in use.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    dirty.current = true;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(flush, debounceMs);
  }, [scenes, song, banks, guests, tempo, userLibrary, debounceMs, flush]);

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
    (result: { project: ProjectFile; library: readonly LibraryEntry[] }): void => {
      const p = result.project;
      embedded.current = p.patches;
      setScenes([...p.scenes]);
      setSong([...p.song]);
      setBanks([...p.banks]);
      setGuests([...p.guests]);
      setTempo(clampTempo(p.tempo));
      setSelectedScene(0);
      setUserLibrary([...result.library]);
    },
    [],
  );

  return {
    replaceProject,
    scenes,
    setScenes,
    song,
    setSong,
    banks,
    setBanks,
    guests,
    setGuests,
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
