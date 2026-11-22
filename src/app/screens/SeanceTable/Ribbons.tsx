import type { CSSProperties, DragEvent } from "react";
import { DEFAULT_SESSION_TEMPO, describeLock } from "../../audio/tempo.js";
import type { Lock } from "../../audio/tempo.js";
import { effectiveMix, isAudible } from "../../lib/seance.js";
import type { Mix, Ribbon, Track, TrackStatus } from "../../lib/seance.js";

// The stems, risen out of the record: one glowing ribbon each, with its name, solo and mute, a
// lock toggle, a tempo line and a status. Solo and mute are real toggle buttons whose labels name
// the stem. Everything arrives as props, so the list renders statically.

/** The dataTransfer type a dragged Track row carries; its value is the Track's kind. */
export const TRACK_DRAG_TYPE = "application/x-gramophantom-track";

export const STRETCH_FAILED_MESSAGE = "The stretch failed, so this one plays at its own speed.";

interface Props {
  /** Tracks to list. Plain Ribbons (the dev preview) are accepted and have no tempo. */
  ribbons: readonly (Ribbon | Track)[];
  mix: Mix;
  onSolo: (kind: string) => void;
  onMute: (kind: string) => void;
  /** Status per kind. A kind with no entry counts as ready. */
  statuses?: Readonly<Record<string, TrackStatus>>;
  /** Kinds that are locked to the session tempo. */
  locked?: readonly string[];
  /** The fold and rate for each locked kind; null or absent when there is no tempo map. */
  locks?: Readonly<Record<string, Lock | null | undefined>>;
  /** Kinds whose stretch failed: they play unstretched and show "Not locked". */
  stretchFailed?: readonly string[];
  sessionTempo?: number;
  /** When given, each row gets a lock toggle and is a drag source. */
  onToggleLock?: (kind: string) => void;
}

const hasTempo = (r: Ribbon | Track): boolean => "tempoBpm" in r && typeof r.tempoBpm === "number" && r.tempoBpm > 0;

export function RibbonList({
  ribbons,
  mix,
  onSolo,
  onMute,
  statuses = {},
  locked = [],
  locks = {},
  stretchFailed = [],
  sessionTempo = DEFAULT_SESSION_TEMPO,
  onToggleLock,
}: Props) {
  const unavailable = ribbons.filter((r) => statuses[r.kind] === "unavailable").map((r) => r.kind);
  const heard = effectiveMix(mix, unavailable);

  return (
    <ul className="st-ribbons" aria-label="Stems">
      {ribbons.map((r, i) => {
        const status: TrackStatus = statuses[r.kind] ?? "ready";
        const gone = status === "unavailable";
        const isLocked = locked.includes(r.kind);
        const failed = stretchFailed.includes(r.kind);
        const soloed = mix.solo.includes(r.kind);
        const muted = mix.mute.includes(r.kind);
        const quiet = !gone && !isAudible(heard, r.kind);
        const lock = locks[r.kind];

        let tempoLine: { tempo: string; rate: string | null; note?: string } | null = null;
        if (failed) tempoLine = { tempo: "Not locked", rate: null, note: STRETCH_FAILED_MESSAGE };
        else if (!hasTempo(r) && "tempoBpm" in r) tempoLine = { tempo: "tempo map coming", rate: null };
        else if (isLocked && lock) tempoLine = describeLock(lock, sessionTempo);

        const cls = ["st-ribbon", quiet ? "st-ribbon-quiet" : "", gone ? "st-ribbon-unavailable" : ""].filter(Boolean).join(" ");
        const draggable = onToggleLock !== undefined && !gone;
        const onDragStart = (e: DragEvent<HTMLLIElement>) => {
          e.dataTransfer.setData(TRACK_DRAG_TYPE, r.kind);
          e.dataTransfer.effectAllowed = "copy";
        };

        return (
          <li
            key={r.kind}
            className={cls}
            style={{ "--i": i } as CSSProperties}
            draggable={draggable || undefined}
            onDragStart={draggable ? onDragStart : undefined}
          >
            <span className="st-ribbon-name">
              {r.label}
              {gone ? <span className="st-sr-only">, unavailable</span> : null}
            </span>
            <span className={`st-ribbon-status st-status-${status}`}>
              {status === "loading" ? "Raising\u2026" : gone ? "Unavailable" : "Ready"}
            </span>
            <span className="st-ribbon-buttons">
              <button type="button" className="st-toggle st-solo" aria-pressed={soloed} aria-label={`Solo ${r.label}`} disabled={gone} onClick={() => onSolo(r.kind)}>
                Solo
              </button>
              <button type="button" className="st-toggle st-mute" aria-pressed={muted} aria-label={`Mute ${r.label}`} disabled={gone} onClick={() => onMute(r.kind)}>
                Mute
              </button>
              {onToggleLock ? (
                <button
                  type="button"
                  className="st-toggle st-lock"
                  aria-pressed={isLocked}
                  aria-label={`Lock ${r.label} to the session tempo`}
                  disabled={gone}
                  onClick={() => onToggleLock(r.kind)}
                >
                  Lock
                </button>
              ) : null}
            </span>
            {tempoLine ? (
              <span className="st-ribbon-tempo">
                <span className="st-tempo-text">{tempoLine.tempo}</span>
                {tempoLine.rate ? <span className="st-tempo-rate">{tempoLine.rate}</span> : null}
                {tempoLine.note ? (
                  <span className="st-tempo-error" role="alert">
                    {tempoLine.note}
                  </span>
                ) : null}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
