import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { parseLevelText } from "../../audio/deskModel.js";
import type { MixTrackId, RoomChoice } from "../../audio/deskModel.js";
import { formatLevel, levelWords, ROOM_LABELS, valueText } from "../../audio/deskText.js";
import type { MeterSink } from "../../engine/meterClock.js";
import { DeskResetConfirm } from "./DeskResetConfirm.js";
import { DeskNumberField, DeskSlider } from "./DeskSlider.js";
import { MASTER_NAME } from "./useDesk.js";
import type { UseDesk } from "./useDesk.js";
import { MixStrip, NEVER_PLAYS_NOTE, ROOM_OFF_NOTE } from "./MixStrip.js";
import { PeakMeter } from "./PeakMeter.js";
import "./mixpanel.css";

// The Mix panel (mixing-desk Requirements 1, 3, 11, 13, 14, 15): the strips in the Program's row order with the
// guest strips after them, and the Master_Strip beside them, outside the scroller so it stays in view.
// The panel holds almost no state: the values and the gestures come from useDesk (task 7.3).

/** Kept in the shipped code so `check-bundle` can find the desk in the Seance chunk, not the entry chunk. */
export const MIX_DESK_CHUNK_MARKER = "__GRAMOPHANTOM_DESK_CHUNK__";

export const MIX_HELP = "Set each spirit's level, pan and room send. Nothing here changes the record's own sound until you move it.";
export const NO_TRACKS_NOTE = "No tracks to mix yet";

const ROOMS = Object.keys(ROOM_LABELS) as RoomChoice[];

export interface MixPanelProps {
  desk: UseDesk;
  /** The Program's glow token name for a strip (for example "glow-voice"), as the Program shows it. */
  glowOf(id: MixTrackId): string;
  /** Strips of a Greyed_Lane. */
  greyed: ReadonlySet<MixTrackId>;
  /** Strips nothing sounds on in the Active_Song (`stripNeverPlays`). */
  neverPlays: ReadonlySet<MixTrackId>;
  /** The engine: meter attach and run flags. */
  watchDesk(id: MixTrackId | "master", sink: MeterSink): () => void;
  setMetersRunning(playing: boolean, shown: boolean, visible: boolean): void;
  /** "Clear over": tells the frame clock to drop the held mark. */
  clearOver?(id: MixTrackId | "master"): void;
  playing: boolean;
}

export function MixPanel({ desk, glowOf, greyed, neverPlays, watchDesk, setMetersRunning, clearOver, playing }: MixPanelProps) {
  const { ids } = desk;
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const [confirming, setConfirming] = useState(false);
  const resetRef = useRef<HTMLButtonElement | null>(null);

  // Meters run while the song plays, the panel is shown (it is mounted only in Arrange) and the page is visible.
  useEffect(() => {
    const push = (): void => setMetersRunning(playing, true, document.visibilityState === "visible");
    push();
    document.addEventListener("visibilitychange", push);
    return () => {
      document.removeEventListener("visibilitychange", push);
    };
  }, [playing, setMetersRunning]);
  useEffect(
    () => () => setMetersRunning(false, false, document.visibilityState === "visible"),
    [setMetersRunning],
  );

  // One stable watch function per strip, so a meter attaches once and not on every render.
  const watchers = useRef(new Map<string, (sink: MeterSink) => () => void>());
  const watchRef = useRef(watchDesk);
  watchRef.current = watchDesk;
  const watchOf = useCallback((id: MixTrackId | "master") => {
    let w = watchers.current.get(id);
    if (w === undefined) {
      w = (sink: MeterSink) => watchRef.current(id, sink);
      watchers.current.set(id, w);
    }
    return w;
  }, []);

  // R13.12: when the focused strip is removed, focus moves to the panel title.
  const lastStrip = useRef<string | null>(null);
  useEffect(() => {
    const was = lastStrip.current;
    if (was === null || ids.includes(was as MixTrackId)) return;
    lastStrip.current = null;
    const active = document.activeElement;
    if (active === null || active === document.body) titleRef.current?.focus();
  }, [ids]);

  const anySolo = ids.some((id) => desk.strip(id).solo);
  const roomOff = desk.room === "off";

  const onRoomKey = (e: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    let to = index;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") to = Math.min(ROOMS.length - 1, index + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") to = Math.max(0, index - 1);
    else return;
    e.preventDefault();
    const next = ROOMS[to];
    if (next === undefined || to === index) return;
    desk.setRoom(next);
    const buttons = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons?.[to]?.focus();
  };

  return (
    <section className="mx-panel" aria-labelledby="mx-title">
      <div className="mx-head">
        <h2 id="mx-title" className="mx-title" ref={titleRef} tabIndex={-1}>
          Mix
        </h2>
        <p className="mx-note mx-help">{MIX_HELP}</p>
        <button ref={resetRef} type="button" className="mx-btn mx-reset-desk" onClick={() => setConfirming(true)}>
          Reset the desk
        </button>
      </div>
      {confirming ? (
        <DeskResetConfirm
          onReset={() => {
            setConfirming(false);
            desk.resetDesk();
            resetRef.current?.focus();
          }}
          onCancel={() => {
            setConfirming(false);
            resetRef.current?.focus();
          }}
        />
      ) : null}

      <div className="mx-desk">
        {ids.length === 0 ? (
          <p className="mx-note mx-empty">{NO_TRACKS_NOTE}</p>
        ) : (
          <div
            className="mx-strips"
            role="group"
            aria-label="Mix strips"
            onFocus={(e) => {
              const slot = (e.target as HTMLElement).closest<HTMLElement>("[data-strip-id]");
              if (slot !== null) lastStrip.current = slot.dataset["stripId"] ?? null;
            }}
          >
            {ids.map((id) => {
              const s = desk.strip(id);
              const never = neverPlays.has(id);
              return (
                <div key={id} className="mx-slot" data-strip-id={id}>
                  <MixStrip
                    id={id}
                    name={desk.nameOf(id)}
                    glow={`var(--${glowOf(id)})`}
                    strip={s}
                    greyed={greyed.has(id)}
                    silencedBySolo={anySolo && !s.solo}
                    disabledReason={never ? NEVER_PLAYS_NOTE : null}
                    roomOff={roomOff}
                    watch={watchOf(id)}
                    onClearOver={(sid) => clearOver?.(sid)}
                    onPreview={desk.onPreview}
                    onCommit={desk.onCommit}
                    onCancel={desk.onCancel}
                    onToggle={desk.onToggle}
                    onReset={desk.onReset}
                  />
                </div>
              );
            })}
          </div>
        )}

        <div className="mx-master" role="group" aria-label={`${MASTER_NAME} strip`}>
          <p className="mx-name">
            <span className="mx-name-text">{MASTER_NAME}</span>
          </p>
          <div className="mx-faderrow">
            <DeskSlider
              control="level"
              value={desk.master}
              label={`${MASTER_NAME} level`}
              valueText={valueText(MASTER_NAME, "level", levelWords(desk.master))}
              onPreview={desk.previewMaster}
              onCommit={desk.commitMaster}
              onCancel={desk.cancelMaster}
            />
            <PeakMeter name={MASTER_NAME} watch={watchOf("master")} onClearOver={() => clearOver?.("master")} />
          </div>
          <DeskNumberField
            label={`${MASTER_NAME} level, type a value`}
            text={formatLevel(desk.master)}
            editText={desk.master === Number.NEGATIVE_INFINITY ? "-inf" : desk.master.toFixed(1)}
            parse={parseLevelText}
            onCommit={desk.commitMaster}
          />
          <div className="mx-group">
            <span className="mx-caption" id="mx-room-caption">
              Room
            </span>
            <div className="mx-rooms" role="radiogroup" aria-labelledby="mx-room-caption">
              {ROOMS.map((r, i) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  className="mx-btn mx-room"
                  aria-checked={desk.room === r}
                  tabIndex={desk.room === r ? 0 : -1}
                  onClick={() => desk.setRoom(r)}
                  onKeyDown={(e) => onRoomKey(e, i)}
                >
                  {ROOM_LABELS[r]}
                </button>
              ))}
            </div>
            <span className="mx-room-off">{roomOff ? ROOM_OFF_NOTE : ""}</span>
          </div>
          {desk.notice !== null ? (
            <p className="mx-notice" role="status">
              {desk.notice}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
// Assigned to the exported component, as the other chunk markers are, so the bundler keeps the string in the Seance chunk.
MixPanel.chunkMarker = MIX_DESK_CHUNK_MARKER;
