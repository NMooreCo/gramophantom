import { useEffect, useRef } from "react";
import type { CSSProperties, DragEvent, ReactNode } from "react";
import { describeLock } from "../../audio/tempo.js";
import type { Lock } from "../../audio/tempo.js";
import { token } from "../../engine/tokens.js";
import { glowToken } from "../../lib/glow.js";
import { isAudible } from "../../lib/seance.js";
import type { Mix, Track, TrackStatus } from "../../lib/seance.js";

/** The dataTransfer type a dragged lane carries; its value is the lane's kind. */
export const TRACK_DRAG_TYPE = "application/x-gramophantom-track";

export const STRETCH_FAILED_MESSAGE = "The stretch failed, so this one plays at its own speed.";

// One lane of the séance table: the kind name, solo, mute and lock toggles, a volume slider, the
// tempo and stretch readout, and a waveform in the lane's glow colour.
//
// Layout contract for the playhead overlay and lane surface (see Lanes.tsx): every lane is a
// two-column grid, the controls in the first column and `.lane-wave` in the second. The wave
// cells of all lanes line up, so one Playhead can span them. `surface` renders inside `.lane-wave`
// (it is positioned over the waveform, which sits underneath in `.lane-wave-draw`).

export interface LaneProps {
  kind: string;
  label: string;
  track: Track;
  mix: Mix;
  /** Mix with unavailable lanes removed, for the "quiet" look. */
  heard: Mix;
  status?: TrackStatus;
  locked?: boolean;
  lock?: Lock | null;
  stretchFailed?: boolean;
  sessionTempo: number;
  volume?: number;
  /** The decoded stem, once the engine has it; the waveform is drawn from it, never fetched twice. */
  buffer?: AudioBuffer | undefined;
  onSolo: (kind: string) => void;
  onMute: (kind: string) => void;
  onToggleLock?: (kind: string) => void;
  onVolume?: (kind: string, volume: number) => void;
  /** Drawn inside the waveform host, over the waveform (task 10.3's LaneSurface). */
  surface?: ReactNode;
}

const hasTempo = (t: Track): boolean => typeof t.tempoBpm === "number" && t.tempoBpm > 0;

/** Draws `buffer` with wavesurfer, loaded lazily the first time the buffer exists. */
function useWaveform(host: React.RefObject<HTMLDivElement | null>, kind: string, buffer: AudioBuffer | undefined): void {
  useEffect(() => {
    const el = host.current;
    if (!el || !buffer) return;
    let handle: { destroy(): void } | null = null;
    let cancelled = false;
    void import("../../engine/waveform.js")
      .then((w) => {
        if (cancelled) return;
        const color = token(glowToken(kind));
        handle = w.drawBuffer(el, buffer, { height: 56, waveColor: color, progressColor: color, cursorColor: "transparent", bars: true });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      handle?.destroy();
    };
  }, [host, kind, buffer]);
}

export function Lane({
  kind,
  label,
  track,
  mix,
  heard,
  status = "ready",
  locked = false,
  lock,
  stretchFailed = false,
  sessionTempo,
  volume = 1,
  buffer,
  onSolo,
  onMute,
  onToggleLock,
  onVolume,
  surface,
}: LaneProps) {
  const host = useRef<HTMLDivElement | null>(null);
  const pressOnSurface = useRef(false);
  useWaveform(host, kind, buffer);

  const gone = status === "unavailable";
  const quiet = !gone && !isAudible(heard, kind);
  const soloed = mix.solo.includes(kind);
  const muted = mix.mute.includes(kind);

  let tempoLine: { tempo: string; rate: string | null; note?: string } | null = null;
  if (stretchFailed) tempoLine = { tempo: "Not locked", rate: null, note: STRETCH_FAILED_MESSAGE };
  else if (!hasTempo(track)) tempoLine = { tempo: "tempo map coming", rate: null };
  else if (locked && lock) tempoLine = describeLock(lock, sessionTempo);

  const statusText =
    status === "loading" ? "Raising\u2026" : gone ? "Unavailable" : kind === "original" ? "reference" : locked ? `locked to ${Math.round(sessionTempo)}` : "risen";
  const cls = ["lane", quiet ? "lane-quiet" : "", gone ? "lane-unavailable" : "", kind === "original" ? "lane-reference" : ""].filter(Boolean).join(" ");
  const draggable = onToggleLock !== undefined && !gone;
  const onDragStart = (e: DragEvent<HTMLDivElement>) => {
    // A press on the waveform's LaneSurface is a phrase drag (R5.1), not a track drag. Without this the
    // browser starts a native drag of the lane, cancels the pointer and the phrase drag never lands.
    if (pressOnSurface.current) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData(TRACK_DRAG_TYPE, kind);
    e.dataTransfer.effectAllowed = "copy";
  };
  const glow = `var(--${glowToken(kind)})`;

  return (
    <div
      className={cls}
      data-lane={kind}
      data-kind={kind}
      style={{ "--lane-glow": glow } as CSSProperties}
      draggable={draggable || undefined}
      onDragStart={draggable ? onDragStart : undefined}
      onPointerDownCapture={(e) => {
        pressOnSurface.current = e.target instanceof Element && e.target.closest(".lane-surface") !== null;
      }}
    >
      <div className="lane-head">
        <div className="lane-title">
          <span className="lane-dot" aria-hidden="true" />
          <span className="lane-name">
            {label}
            {gone ? <span className="st-sr-only">, unavailable</span> : null}
          </span>
          <span className={`st-ribbon-status st-status-${status}`}>
            {statusText}
          </span>
        </div>
        <div className="lane-controls">
          <span className="lane-buttons">
            <button type="button" className="st-toggle st-solo" aria-pressed={soloed} aria-label={`Solo ${label}`} title="Solo" disabled={gone} onClick={() => onSolo(kind)}>
              S
            </button>
            <button type="button" className="st-toggle st-mute" aria-pressed={muted} aria-label={`Mute ${label}`} title="Mute" disabled={gone} onClick={() => onMute(kind)}>
              M
            </button>
            {onToggleLock ? (
              <button
                type="button"
                className="st-toggle st-lock"
                aria-pressed={locked}
                aria-label={`Lock ${label} to the session tempo`}
                title="Lock to the session tempo"
                disabled={gone}
                onClick={() => onToggleLock(kind)}
              >
                L
              </button>
            ) : null}
          </span>
          <input
            type="range"
            className="lane-volume"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            aria-label={`Volume ${label}`}
            disabled={gone || !onVolume}
            onChange={(e) => onVolume?.(kind, Number(e.currentTarget.value))}
          />
        </div>
      </div>
      <div className="lane-wave" data-lane={kind}>
        <div className="lane-wave-draw" ref={host} aria-hidden="true" />
        {surface}
        {tempoLine ? (
          <span className="st-ribbon-tempo lane-tempo">
            <span className="st-tempo-text">{tempoLine.tempo}</span>
            {tempoLine.rate ? <span className="st-tempo-rate">{tempoLine.rate}</span> : null}
            {tempoLine.note ? (
              <span className="st-tempo-error" role="alert">
                {tempoLine.note}
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
    </div>
  );
}
