// The Mixing_Desk's state (mixing-desk Requirements 1, 2, 9 and 13). The panel and its strips hold no state:
// they show what this hook returns and report gestures back through it.
//
// A gesture on a control is one of two things:
//   - a draft (a drag, or a key run): the value lives here, is shown, and is applied to the live engine through
//     `resolveMix` and `table.setDesk`. The Project's Mix is not touched, so nothing saves, nothing is announced
//     and no Undo step is kept.
//   - a completed gesture (a release, a key run that ended, Home, a typed value confirmed, a toggle, Reset strip,
//     Reset the desk, a Room choice): one `setMix` (one autosave through the Store path), one `keepMixUndo` and one
//     `say()`. A gesture that changes nothing does none of the three.
// Escape (`onCancel`) drops the draft: the stored value shows again, nothing saves.
//
// The live graph follows `viewMix` (the stored Mix with the open drafts applied) from one effect, so an Undo, an
// import and a song switch update it the same way as a drag does. The engine is reached only through `table`.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DeskControl } from "../../audio/deskKeys.js";
import { DEFAULT_MIX, DEFAULT_STRIP, isDefaultMix, stripOf, withStrip } from "../../audio/deskModel.js";
import type { DeskMix, DeskStrip, MixTrackId, RoomChoice } from "../../audio/deskModel.js";
import { announceText, levelWords, panWords, ROOM_LABELS, sendWords } from "../../audio/deskText.js";
import { guestShortTitle } from "../../audio/guestEntry.js";
import type { GuestEntry } from "../../audio/guestEntry.js";
import { resolveMix } from "../../audio/mixParams.js";
import type { MixParams } from "../../audio/mixParams.js";
import { deskStripsOf } from "../../audio/mixTracks.js";
import type { TrackRow } from "../../audio/trackPlan.js";
import { say } from "../../components/Announcer.js";
import type { UseProject } from "./useProject.js";
import type { UseScenes } from "./useScenes.js";
import type { UseTable } from "./useTable.js";

export const MASTER_NAME = "Master";

export interface UseDeskInput {
  project: Pick<UseProject, "mix" | "setMix">;
  scenes: Pick<UseScenes, "keepMixUndo">;
  table: Pick<UseTable, "status" | "setDesk" | "activateDesk" | "deskNotice">;
  /** The Program's rows for the Active_Song (`tracksOf`). The strips are these rows, then the guests: never a subset. */
  rows: readonly Pick<TrackRow, "id" | "name">[];
  /** The Project's Guest_Entries. */
  guests: readonly Pick<GuestEntry, "id" | "title">[];
}

export interface UseDesk {
  /** Every strip, in the Program's row order with the guest strips last (`deskStripsOf`). */
  ids: readonly MixTrackId[];
  /** The text the Program uses for the Track; a guest's short title; "Master" for the master. */
  nameOf(id: MixTrackId | "master"): string;
  /** The stored Mix with any open drafts applied: what the panel shows and the engine plays. */
  mix: DeskMix;
  /** The values to show for one strip (stored, or the draft of an open gesture). */
  strip(id: MixTrackId): DeskStrip;
  master: number;
  room: RoomChoice;
  /** The Mix resolved for the engine and the bounce, for `ids`. */
  params: MixParams;
  /** The engine's notice (a Room that could not be built), else null. */
  notice: string | null;

  // The strip callbacks, shaped for MixStrip's props.
  onPreview(id: MixTrackId, control: DeskControl, value: number): void;
  onCommit(id: MixTrackId, control: DeskControl, value: number): void;
  onCancel(id: MixTrackId, control: DeskControl): void;
  onToggle(id: MixTrackId, which: "mute" | "solo", next: boolean): void;
  /** "Reset strip": the strip's five values go to the Default_Strip; every other strip is unchanged. */
  onReset(id: MixTrackId): void;

  // The Master_Strip, whose Level is `master` and whose Room is `room`.
  previewMaster(value: number): void;
  commitMaster(value: number): void;
  cancelMaster(): void;
  setRoom(room: RoomChoice): void;

  /** "Reset the desk", called only after the user confirmed: the Mix becomes the Default_Mix, as one gesture. */
  resetDesk(): void;
}

interface Draft {
  id: MixTrackId | "master";
  control: DeskControl;
  value: number;
}

const draftKey = (id: string, control: DeskControl): string => `${id}|${control}`;

const CONTROL_WORD: Readonly<Record<DeskControl, string>> = { level: "level", pan: "pan", send: "room send" };

function spokenValue(control: DeskControl, value: number): string {
  return control === "level" ? levelWords(value) : control === "pan" ? panWords(value) : sendWords(value);
}

function withDraft(mix: DeskMix, d: Draft): DeskMix {
  if (d.id === "master") return d.value === mix.master ? mix : { ...mix, master: d.value };
  return stripOf(mix, d.id)[d.control] === d.value ? mix : withStrip(mix, d.id, { [d.control]: d.value });
}

/** True when the two Mixes hold the same values (strips are kept sorted and without defaults, so this is exact). */
function sameMix(a: DeskMix, b: DeskMix): boolean {
  if (a === b) return true;
  if (a.master !== b.master || a.room !== b.room || a.strips.length !== b.strips.length) return false;
  return a.strips.every((s, i) => {
    const o = b.strips[i];
    return (
      o !== undefined &&
      s.id === o.id &&
      s.level === o.level &&
      s.pan === o.pan &&
      s.send === o.send &&
      s.mute === o.mute &&
      s.solo === o.solo
    );
  });
}

export function useDesk(input: UseDeskInput): UseDesk {
  const { project, scenes, table, rows, guests } = input;
  const stored = project.mix;

  // The strip ids: stable while the list is the same, so the engine is not told again on every render.
  const computed = deskStripsOf(rows, guests);
  const idsKey = computed.join("\n");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ids = useMemo<readonly MixTrackId[]>(() => computed, [idsKey]);

  const names = new Map<string, string>();
  for (const r of rows) names.set(r.id, r.name);
  for (const g of guests) names.set(`guest:${g.id}`, guestShortTitle(g.title));
  const namesRef = useRef(names);
  namesRef.current = names;
  const nameOf = useCallback(
    (id: MixTrackId | "master"): string => (id === "master" ? MASTER_NAME : (namesRef.current.get(id) ?? id)),
    [],
  );

  const live = useRef({ project, scenes });
  live.current = { project, scenes };
  /** The Mix as the next gesture will find it: updated at once by a commit, so two commits in a row build on each other. */
  const mixRef = useRef(stored);
  mixRef.current = stored;

  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(new Map());
  const [edited, setEdited] = useState(false);

  const viewMix = useMemo(() => {
    let m = stored;
    for (const d of drafts.values()) m = withDraft(m, d);
    return m;
  }, [stored, drafts]);

  const params = useMemo(() => resolveMix(viewMix, ids), [viewMix, ids]);

  // The live graph follows the shown Mix; once the engine is ready it is told again (it ignores calls before).
  const { status, setDesk, activateDesk } = table;
  useEffect(() => {
    setDesk(params);
  }, [params, status, setDesk]);

  // R9.14 and the design: analysers may exist from the first edit, or when a non-default Mix is loaded.
  const active = edited || !isDefaultMix(stored);
  useEffect(() => {
    if (active && status === "ready") activateDesk();
  }, [active, status, activateDesk]);

  const setDraft = useCallback((d: Draft): void => {
    setEdited(true);
    setDrafts((prev) => {
      const key = draftKey(d.id, d.control);
      if (prev.get(key)?.value === d.value) return prev;
      return new Map(prev).set(key, d);
    });
  }, []);

  const dropDraft = useCallback((id: string, control?: DeskControl): void => {
    setDrafts((prev) => {
      const keys = [...prev.keys()].filter((k) => (control === undefined ? k.startsWith(`${id}|`) : k === draftKey(id, control)));
      if (keys.length === 0) return prev;
      const next = new Map(prev);
      for (const k of keys) next.delete(k);
      return next;
    });
  }, []);

  /** One completed gesture: one setMix, one keepMixUndo, one say(). Nothing at all when the Mix did not change. */
  const complete = useCallback((next: DeskMix, label: string, spoken: string): void => {
    const prev = mixRef.current;
    if (sameMix(prev, next)) return;
    mixRef.current = next;
    setEdited(true);
    live.current.project.setMix(next);
    live.current.scenes.keepMixUndo(prev, label);
    say(spoken);
  }, []);

  const onPreview = useCallback(
    (id: MixTrackId, control: DeskControl, value: number): void => setDraft({ id, control, value }),
    [setDraft],
  );

  const onCommit = useCallback(
    (id: MixTrackId, control: DeskControl, value: number): void => {
      const name = nameOf(id);
      complete(
        withStrip(mixRef.current, id, { [control]: value }),
        `${name} ${CONTROL_WORD[control]}`,
        announceText(name, CONTROL_WORD[control], spokenValue(control, value)),
      );
      dropDraft(id, control);
    },
    [complete, dropDraft, nameOf],
  );

  const onCancel = useCallback((id: MixTrackId, control: DeskControl): void => dropDraft(id, control), [dropDraft]);

  const onToggle = useCallback(
    (id: MixTrackId, which: "mute" | "solo", next: boolean): void => {
      const name = nameOf(id);
      complete(withStrip(mixRef.current, id, { [which]: next }), `${name} ${which}`, announceText(name, which, next ? "on" : "off"));
    },
    [complete, nameOf],
  );

  const onReset = useCallback(
    (id: MixTrackId): void => {
      const name = nameOf(id);
      dropDraft(id);
      const next = withStrip(mixRef.current, id, DEFAULT_STRIP);
      if (sameMix(mixRef.current, next)) {
        setEdited(true);
        say(`${name} strip is already at its start.`);
        return;
      }
      complete(next, `${name} reset`, `${name} strip reset.`);
    },
    [complete, dropDraft, nameOf],
  );

  const previewMaster = useCallback((value: number): void => setDraft({ id: "master", control: "level", value }), [setDraft]);
  const commitMaster = useCallback(
    (value: number): void => {
      complete({ ...mixRef.current, master: value }, "master level", announceText(MASTER_NAME, "level", levelWords(value)));
      dropDraft("master", "level");
    },
    [complete, dropDraft],
  );
  const cancelMaster = useCallback((): void => dropDraft("master", "level"), [dropDraft]);

  const setRoom = useCallback(
    (room: RoomChoice): void => {
      complete({ ...mixRef.current, room }, "room", `Room ${ROOM_LABELS[room]}.`);
    },
    [complete],
  );

  const resetDesk = useCallback((): void => {
    setDrafts((prev) => (prev.size === 0 ? prev : new Map()));
    if (isDefaultMix(mixRef.current)) {
      setEdited(true);
      say("The desk is already at its start.");
      return;
    }
    complete(DEFAULT_MIX, "desk reset", "The desk is reset.");
  }, [complete]);

  const strip = useCallback((id: MixTrackId): DeskStrip => stripOf(viewMix, id), [viewMix]);

  return {
    ids,
    nameOf,
    mix: viewMix,
    strip,
    master: viewMix.master,
    room: viewMix.room,
    params,
    notice: table.deskNotice,
    onPreview,
    onCommit,
    onCancel,
    onToggle,
    onReset,
    previewMaster,
    commitMaster,
    cancelMaster,
    setRoom,
    resetDesk,
  };
}
