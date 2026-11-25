import { useId } from "react";
import type { CSSProperties } from "react";
import type { DeskControl } from "../../audio/deskKeys.js";
import { PAN_MAX, PAN_MIN, SEND_MAX, SEND_MIN, parseLevelText, parseWholeText } from "../../audio/deskModel.js";
import type { DeskStrip, MixTrackId } from "../../audio/deskModel.js";
import { formatLevel, formatPan, formatSend, levelWords, panWords, sendWords, valueText } from "../../audio/deskText.js";
import type { MeterSink } from "../../engine/meterClock.js";
import { DeskNumberField, DeskSlider } from "./DeskSlider.js";
import { GREYED_NOTE } from "./GreyedLane.js";
import { PeakMeter } from "./PeakMeter.js";
import "./mixpanel.css";

// One Mix_Strip (Requirements 1, 2, 13, 14): the Track's name, a Peak_Meter, the Level fader and its number
// field, Pan, Room_Send, Mute, Solo and "Reset strip". The strip holds no state: values come in as props and
// every gesture goes out through callbacks that carry the strip's id. The state hook is useDesk (task 7.3);
// the panel that lays the strips out is MixPanel (task 7.4).

export const NEVER_PLAYS_NOTE = "plays nothing in this song";
export const SILENCED_BY_SOLO_NOTE = "silenced by solo";
export const ROOM_OFF_NOTE = "Room is off";

export interface MixStripProps {
  id: MixTrackId;
  /** The Track's name as the Program shows it. Always drawn as text. */
  name: string;
  /** The Track's glow as a CSS value, for example "var(--glow-voice)". Becomes `--track-glow`. */
  glow: string;
  /** The values to show: the stored strip, or the draft of an open gesture. */
  strip: DeskStrip;
  /** A Greyed_Lane: a hatched strip with the fixed sentence and no controls. */
  greyed?: boolean;
  /** Another strip has solo on and this one does not. Drawn as text and a dashed edge, never colour alone. */
  silencedBySolo?: boolean;
  /** Set for a Track nothing sounds on: every control but "Reset strip" is `aria-disabled` and this reason is shown. */
  disabledReason?: string | null;
  /** The Room_Choice is `off`: "Room is off" is drawn beside the send. */
  roomOff: boolean;
  /** Attaches this strip's Peak_Meter sink to the engine. */
  watch?: (sink: MeterSink) => () => void;
  onClearOver?: (id: MixTrackId) => void;
  /** Every step of a drag or key run. */
  onPreview(id: MixTrackId, control: DeskControl, value: number): void;
  /** One completed gesture: a release, a key run end, Home, or a typed value confirmed with Enter. */
  onCommit(id: MixTrackId, control: DeskControl, value: number): void;
  /** Escape, a pointer cancel or a drag that ended where it began: restore, save nothing. */
  onCancel(id: MixTrackId, control: DeskControl): void;
  onToggle(id: MixTrackId, which: "mute" | "solo", next: boolean): void;
  onReset(id: MixTrackId): void;
}

function levelEdit(level: number): string {
  return level === Number.NEGATIVE_INFINITY ? "-inf" : level.toFixed(1);
}

export function MixStrip(p: MixStripProps) {
  const { id, name, strip } = p;
  const reasonId = useId();
  const style = { "--track-glow": p.glow } as CSSProperties;

  if (p.greyed) {
    return (
      <div className="mx-strip mx-strip-greyed" role="group" aria-label={`${name}, ${GREYED_NOTE}`} style={style}>
        <p className="mx-name">
          <span className="mx-dot" aria-hidden="true" />
          <span className="mx-name-text">{name}</span>
        </p>
        <p className="mx-note mx-greyed-note">{GREYED_NOTE}</p>
      </div>
    );
  }

  const disabled = typeof p.disabledReason === "string" && p.disabledReason !== "";
  const common = (control: DeskControl) => ({
    control,
    disabled,
    describedBy: reasonId,
    onPreview: (v: number) => p.onPreview(id, control, v),
    onCommit: (v: number) => p.onCommit(id, control, v),
    onCancel: () => p.onCancel(id, control),
  });
  const toggle = (which: "mute" | "solo", word: "Mute" | "Solo") => (
    <button
      type="button"
      className="mx-btn mx-toggle"
      aria-pressed={strip[which]}
      aria-disabled={disabled || undefined}
      aria-describedby={disabled ? reasonId : undefined}
      aria-label={`${word} ${name}`}
      onClick={() => {
        if (!disabled) p.onToggle(id, which, !strip[which]);
      }}
    >
      {word}
    </button>
  );

  return (
    <div
      className="mx-strip"
      role="group"
      aria-label={`${name} strip`}
      data-silenced={p.silencedBySolo ? "true" : undefined}
      data-disabled={disabled ? "true" : undefined}
      style={style}
    >
      <p className="mx-name">
        <span className="mx-dot" aria-hidden="true" />
        <span className="mx-name-text">{name}</span>
      </p>

      <div className="mx-faderrow">
        <DeskSlider
          {...common("level")}
          value={strip.level}
          label={`${name} level`}
          valueText={valueText(name, "level", levelWords(strip.level))}
        />
        <PeakMeter name={name} {...(p.watch ? { watch: p.watch } : {})} onClearOver={() => p.onClearOver?.(id)} />
      </div>
      <DeskNumberField
        label={`${name} level, type a value`}
        text={formatLevel(strip.level)}
        editText={levelEdit(strip.level)}
        parse={parseLevelText}
        onCommit={(v) => p.onCommit(id, "level", v)}
        disabled={disabled}
        describedBy={reasonId}
      />

      <div className="mx-group">
        <span className="mx-caption" aria-hidden="true">
          Pan
        </span>
        <DeskSlider
          {...common("pan")}
          value={strip.pan}
          label={`${name} pan`}
          valueText={valueText(name, "pan", panWords(strip.pan))}
        />
        <DeskNumberField
          label={`${name} pan, type a value`}
          text={formatPan(strip.pan)}
          editText={String(strip.pan)}
          parse={(t) => parseWholeText(t, PAN_MIN, PAN_MAX)}
          onCommit={(v) => p.onCommit(id, "pan", v)}
          disabled={disabled}
          describedBy={reasonId}
        />
      </div>

      <div className="mx-group">
        <span className="mx-caption" aria-hidden="true">
          Send
        </span>
        <DeskSlider
          {...common("send")}
          value={strip.send}
          label={`${name} room send`}
          valueText={valueText(name, "room send", sendWords(strip.send))}
        />
        <DeskNumberField
          label={`${name} room send, type a value`}
          text={formatSend(strip.send)}
          editText={String(strip.send)}
          parse={(t) => parseWholeText(t, SEND_MIN, SEND_MAX)}
          onCommit={(v) => p.onCommit(id, "send", v)}
          disabled={disabled}
          describedBy={reasonId}
        />
        <span className="mx-room-off">{p.roomOff ? ROOM_OFF_NOTE : ""}</span>
      </div>

      <div className="mx-toggles">
        {toggle("mute", "Mute")}
        {toggle("solo", "Solo")}
      </div>
      <button type="button" className="mx-btn mx-reset" aria-label={`Reset strip ${name}`} onClick={() => p.onReset(id)}>
        Reset strip
      </button>

      <div className="mx-status">
        {disabled ? (
          <p id={reasonId} className="mx-note">
            {p.disabledReason}
          </p>
        ) : null}
        {p.silencedBySolo ? <p className="mx-note mx-silenced">{SILENCED_BY_SOLO_NOTE}</p> : null}
      </div>
    </div>
  );
}
