import type { ReactNode } from "react";
import { DEFAULT_SESSION_TEMPO } from "../../audio/tempo.js";
import type { Lock } from "../../audio/tempo.js";
import { effectiveMix } from "../../lib/seance.js";
import type { LaneModel, Mix, TrackStatus } from "../../lib/seance.js";
import { GreyedLane } from "./GreyedLane.js";
import { Lane } from "./Lane.js";
import "./lanes.css";

// The lane list. Shared waveform column: `.lanes` is `position: relative` and sets
// `--lanes-head-w`, the width of every lane's controls column. `.lanes-wave-column` is an
// absolutely positioned, pointer-transparent box covering exactly the waveform cells of all lanes
// (left = --lanes-head-w, right = 0, full height). Pass the single Playhead overlay as `overlay`
// and it spans every lane, greyed ones included. Per-lane overlays go in `surfaceFor`, which fills
// the `surface` slot inside each lane's `.lane-wave`.

interface Props {
  lanes: readonly LaneModel[];
  mix: Mix;
  onSolo: (kind: string) => void;
  onMute: (kind: string) => void;
  onToggleLock?: (kind: string) => void;
  onVolume?: (kind: string, volume: number) => void;
  statuses?: Readonly<Record<string, TrackStatus>>;
  locked?: readonly string[];
  locks?: Readonly<Record<string, Lock | null | undefined>>;
  stretchFailed?: readonly string[];
  volumes?: Readonly<Record<string, number>>;
  buffers?: ReadonlyMap<string, AudioBuffer>;
  sessionTempo?: number;
  surfaceFor?: (lane: LaneModel) => ReactNode;
  /** The Playhead overlay; rendered once in the shared waveform column. */
  overlay?: ReactNode;
}

export function Lanes({
  lanes,
  mix,
  onSolo,
  onMute,
  onToggleLock,
  onVolume,
  statuses = {},
  locked = [],
  locks = {},
  stretchFailed = [],
  volumes = {},
  buffers,
  sessionTempo = DEFAULT_SESSION_TEMPO,
  surfaceFor,
  overlay,
}: Props) {
  const unavailable = lanes.filter((l) => statuses[l.kind] === "unavailable").map((l) => l.kind);
  const heard = effectiveMix(mix, unavailable);

  return (
    <div className="lanes" role="group" aria-label="Stems">
      {lanes.map((lane) => {
        if (lane.type === "withheld") return <GreyedLane key={lane.kind} kind={lane.kind} label={lane.label} />;
        const surface = surfaceFor?.(lane);
        return (
          <Lane
            key={lane.kind}
            kind={lane.kind}
            label={lane.label}
            track={lane.track}
            mix={mix}
            heard={heard}
            status={statuses[lane.kind] ?? "ready"}
            locked={locked.includes(lane.kind)}
            lock={locks[lane.kind] ?? null}
            stretchFailed={stretchFailed.includes(lane.kind)}
            sessionTempo={sessionTempo}
            volume={volumes[lane.kind] ?? 1}
            buffer={buffers?.get(lane.kind)}
            onSolo={onSolo}
            onMute={onMute}
            {...(onToggleLock ? { onToggleLock } : {})}
            {...(onVolume ? { onVolume } : {})}
            {...(surface !== undefined ? { surface } : {})}
          />
        );
      })}
      {overlay !== undefined ? (
        <div className="lanes-wave-column">{overlay}</div>
      ) : null}
    </div>
  );
}
