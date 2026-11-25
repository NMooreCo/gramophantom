// The Chop_Panel (the-program R8, R10): pick a stretch of any lane, slice it Equal 8, Equal 16, On
// transients, On beats or By hand, and write the slices to pads. Presentational over useChop.
import { useRef } from "react";
import type { KeyboardEvent } from "react";
import { MAX_BANKS, PADS_PER_BANK, bankLetter } from "../../audio/padBank";
import type { PadBank } from "../../audio/padBank";
import { peaksOf } from "../../audio/peaks";
import { CHOP_METHODS, MIN_SLICE_S } from "../../audio/slicing";
import type { ChopMethod } from "../../audio/slicing";
import type { ChopSlice } from "../../audio/onsets";
import type { UseChop } from "./useChop.js";

export const CHOP_PICK_STRETCH = "Pick a stretch of a lane first";
export const CHOP_REASONS = {
  "no-stretch": CHOP_PICK_STRETCH,
  "not-decoded": "That lane has not finished loading.",
  "no-beats": "No beats in this stretch",
  "no-transients": "No hits found in this stretch. Try Equal 8 or By hand.",
} as const;
const METHOD_TEXT: Record<ChopMethod, string> = {
  "equal-8": "Equal 8",
  "equal-16": "Equal 16",
  transients: "Transients",
  beats: "Beats",
  "by-hand": "By hand",
};
const WAVE_BARS = 90;

export interface ChopPanelProps {
  chop: UseChop;
  lanes: readonly { kind: string; label: string; greyed: boolean }[];
  buffer(lane: string): AudioBuffer | undefined;
  banks: readonly PadBank[];
  currentBank: number;
  fillFrom: number;
  onFillFrom(pad: number): void;
  onFill(slices: readonly ChopSlice[], lane: string): void;
  onAddBank(slices: readonly ChopSlice[], lane: string): void;
  onPreview(slice: ChopSlice, lane: string): void;
  message: string;
  /** guest-spirits: a second panel in the picker needs its own ids and button words. */
  idPrefix?: string;
  fillLabel?: string;
  newBankLabel?: string;
  /** When set, the fill button is off and this text says why. */
  fillOff?: string;
}

const fmt = (t: number): string => t.toFixed(2);

export function ChopPanel(props: ChopPanelProps) {
  const { chop, lanes, banks, currentBank, fillFrom } = props;
  const px = props.idPrefix ?? "cp";
  const s = chop.stretch;
  const markers = useRef<(HTMLDivElement | null)[]>([]);
  const laneLabel = (k: string): string => lanes.find((l) => l.kind === k)?.label ?? k;
  const buf = s === null ? undefined : props.buffer(s.lane);
  // 90 peaks of the stretch: cheap enough to read on each render.
  const peaks = ((): number[] | null => {
    if (s === null || buf === undefined) return null;
    const from = Math.max(0, Math.floor(s.start * buf.sampleRate));
    const to = Math.max(from, Math.min(buf.length, Math.ceil(s.end * buf.sampleRate)));
    return peaksOf(buf.getChannelData(0).subarray(from, to), WAVE_BARS);
  })();
  const usable = s !== null && s.end - s.start >= 0.08 - 1e-9 && chop.slices.length > 0;
  const reason = chop.outcome.ok ? null : CHOP_REASONS[chop.outcome.reason];
  const letter = bankLetter(currentBank);
  const room = PADS_PER_BANK - fillFrom;
  const len = s === null ? 1 : Math.max(1e-6, s.end - s.start);
  const pct = (t: number): string => `${(((t - (s?.start ?? 0)) / len) * 100).toFixed(2)}%`;

  const markerKey = (e: KeyboardEvent<HTMLDivElement>, i: number): void => {
    const sl = chop.slices;
    const at = sl[i]?.end;
    if (at === undefined || s === null) return;
    const step = e.shiftKey ? 0.001 : 0.01;
    let to: number | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") to = at - step;
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") to = at + step;
    else if (e.key === "Home") to = (sl[i]?.start ?? at) + MIN_SLICE_S;
    else if (e.key === "End") to = (sl[i + 1]?.end ?? at) - MIN_SLICE_S;
    else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      chop.removeMarker(i);
      return;
    } else if (e.key === "Insert") {
      e.preventDefault();
      const a = sl[i];
      if (a !== undefined) chop.addMarker((a.start + a.end) / 2);
      return;
    }
    if (to === null) return;
    e.preventDefault();
    chop.moveMarker(i, to);
  };

  return (
    <section className="cp" aria-labelledby={`${px}-title`}>
      <div className="pb-head">
        <h2 className="st-heading" id={`${px}-title`}>
          Chop
        </h2>
        <span className="st-sub">{s === null ? "no stretch" : `${laneLabel(s.lane)} · ${fmt(s.start)} to ${fmt(s.end)} s`}</span>
      </div>
      <div className="cp-stretch">
        <label className="pb-field">
          <span>Lane to chop</span>
          <select
            value={s?.lane ?? ""}
            onChange={(e) => {
              const lane = e.currentTarget.value;
              const base = s ?? { lane, start: 0, end: Math.min(8, props.buffer(lane)?.duration ?? 8) };
              chop.setStretch({ ...base, lane });
            }}
          >
            {s === null ? <option value="">Choose a lane</option> : null}
            {lanes.map((l) => (
              <option key={l.kind} value={l.kind} disabled={l.greyed}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        {(["start", "end"] as const).map((k) => (
          <label key={k} className="pb-field cp-time">
            <span>{k === "start" ? "Start" : "End"} (seconds)</span>
            <input
              type="number"
              step="0.01"
              min={0}
              value={s === null ? "" : fmt(s[k])}
              disabled={s === null}
              onChange={(e) => {
                const v = Number(e.currentTarget.value);
                if (s !== null && Number.isFinite(v) && v >= 0) chop.setStretch({ ...s, [k]: v });
              }}
            />
          </label>
        ))}
        {!chop.following ? (
          <button type="button" className="pb-btn" onClick={() => chop.setStretch(null)}>
            Use the phrase
          </button>
        ) : null}
      </div>
      <div className="cp-wave" role="img" aria-label={s === null ? "No stretch" : `${laneLabel(s.lane)} stretch with ${chop.slices.length} slices`}>
        {peaks?.map((p, i) => <span key={i} className="cp-bar" style={{ height: `${Math.max(4, Math.round(p * 100))}%` }} />)}
        {chop.slices.map((sl, i) => (
          <span key={`n${i}`} className="cp-num" aria-hidden="true" style={{ left: `calc(${pct(sl.start)} + 4px)` }}>
            {i + 1}
          </span>
        ))}
        {chop.slices.slice(0, -1).map((sl, i) => (
          <div
            key={`m${i}`}
            className="cp-marker"
            role="slider"
            tabIndex={0}
            aria-label={`Slice marker ${i + 1} at ${fmt(sl.end)} seconds`}
            aria-valuemin={Number((chop.slices[i]?.start ?? 0).toFixed(3))}
            aria-valuemax={Number((chop.slices[i + 1]?.end ?? 0).toFixed(3))}
            aria-valuenow={Number(sl.end.toFixed(3))}
            aria-valuetext={`${fmt(sl.end)} s`}
            style={{ left: pct(sl.end) }}
            ref={(el) => {
              markers.current[i] = el;
            }}
            onKeyDown={(e) => markerKey(e, i)}
          />
        ))}
      </div>
      <p className="pb-help">Markers: arrows move 10 ms, Shift and arrows 1 ms, Home and End go to the limits, Insert splits a slice, Delete joins two.</p>
      <div className="cp-methods" role="group" aria-label="Slice by">
        <span className="knob-group-title" aria-hidden="true">
          Slice by
        </span>
        {CHOP_METHODS.map((m) => (
          <button key={m} type="button" className="pb-chip" aria-pressed={chop.method === m} onClick={() => chop.setMethod(m)}>
            {METHOD_TEXT[m]}
          </button>
        ))}
        <button type="button" className="pb-chip" aria-pressed={chop.snap} onClick={() => chop.setSnap(!chop.snap)}>
          Snap to zero crossings
        </button>
      </div>
      <div className="cp-slices" role="group" aria-label="Slices">
        {chop.slices.map((sl, i) => (
          <button key={i} type="button" className="pb-btn cp-slice" onClick={() => s !== null && props.onPreview(sl, s.lane)}>
            Preview slice {i + 1}
          </button>
        ))}
        {chop.method === "by-hand" && chop.slices.length > 0 && chop.slices.length < 16 ? (
          <button
            type="button"
            className="pb-btn"
            onClick={() => {
              const longest = chop.slices.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
              chop.addMarker((longest.start + longest.end) / 2);
            }}
          >
            Add marker
          </button>
        ) : null}
        {chop.method === "by-hand" && chop.slices.length > 1 ? (
          <button type="button" className="pb-btn" onClick={() => chop.removeMarker(chop.slices.length - 2)}>
            Remove marker
          </button>
        ) : null}
      </div>
      <div className="cp-actions">
        <label className="pb-field">
          <span>First pad</span>
          <select value={String(fillFrom)} onChange={(e) => props.onFillFrom(Number(e.currentTarget.value))}>
            {Array.from({ length: PADS_PER_BANK }, (_, i) => (
              <option key={i} value={String(i)}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="pb-btn cp-primary"
          aria-disabled={!usable || props.fillOff !== undefined || undefined}
          aria-describedby={usable && props.fillOff === undefined ? undefined : `${px}-reason`}
          onClick={() => {
            if (usable && props.fillOff === undefined && s !== null) props.onFill(chop.slices, s.lane);
          }}
        >
          {props.fillLabel ?? `Fill bank ${letter} from ${fillFrom + 1}`}
        </button>
        <button
          type="button"
          className="pb-btn"
          aria-disabled={!usable || banks.length >= MAX_BANKS || undefined}
          aria-describedby={usable ? undefined : `${px}-reason`}
          onClick={() => {
            if (usable && s !== null) props.onAddBank(chop.slices, s.lane);
          }}
        >
          {props.newBankLabel ?? "Add as new bank"}
        </button>
        {usable && chop.slices.length > room ? (
          <span className="pe-hint">
            {chop.slices.length - room} of {chop.slices.length} slices will not fit from pad {fillFrom + 1}.
          </span>
        ) : null}
        {reason !== null || props.fillOff !== undefined ? (
          <span className="pe-hint" id={`${px}-reason`}>
            {props.fillOff ?? reason}
          </span>
        ) : null}
      </div>
      <p className="pb-message" role="status">
        {props.message}
      </p>
    </section>
  );
}
