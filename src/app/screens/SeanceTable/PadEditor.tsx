// The pad editor (the-program R3.11 to R3.14, R4.2 to R4.7): one Pad's slice, label and settings,
// as grouped bakelite Knobs, with the mode, reverse and choke-group toggles.
import { useState } from "react";
import { MIN_PAD_SLICE, PAD_MODES, PAD_RANGES, bankLetter } from "../../audio/padBank";
import type { ChokeGroup, PadBank, PadMode, PadNumberSetting, PadSettings } from "../../audio/padBank";
import { knobSpecFromRange } from "../../audio/knobScale";
import { padKeyLabel } from "../../audio/padKeys";
import { Knob, KnobGroup } from "../../components/Knob.js";
import { PAD_EMPTY_HINT } from "./PadBankPanel.js";
import type { LaneSelection } from "./PadBankPanel.js";

export interface PadEditorProps {
  bank: PadBank;
  bankIndex: number;
  index: number;
  laneName(kind: string, record?: string): string;
  /** Seconds of a Lane, or 0 when it is not decoded. */
  laneLength(kind: string, record?: string): number;
  /** The current Lane selection (80 ms or longer), or null. */
  selection: LaneSelection | null;
  onSetting<K extends keyof PadSettings>(key: K, value: PadSettings[K]): void;
  /** Sets the slice times; returns a refusal message or null. */
  onSliceTimes(start: number, end: number): string | null;
  onLabel(label: string): string | null;
  onFill(): void;
  onClear(): void;
  onPreview(): void;
}

const MODE_TEXT: Record<PadMode, string> = { "one-shot": "One-shot", hold: "Hold", loop: "Loop" };
const SPEC = (k: PadNumberSetting) => knobSpecFromRange(k, PAD_RANGES[k]);
const CAPTION: Record<PadNumberSetting, string> = {
  pitch: "Pitch",
  gainDb: "Gain",
  attackMs: "Attack",
  releaseMs: "Release",
  cutoffHz: "Filter",
  warblePct: "Warble",
};

export function PadEditor(props: PadEditorProps) {
  const { bank, bankIndex, index, laneName, laneLength, selection } = props;
  const pad = bank.pads[index] ?? null;
  const key = padKeyLabel(index);
  const who = `Pad ${index + 1} (${key}) of bank ${bankLetter(bankIndex)}`;
  const [note, setNote] = useState("");
  const [labelDraft, setLabelDraft] = useState<string | null>(null);
  const canFill = selection !== null && selection.end - selection.start >= 0.08 - 1e-9;

  const fillButton = (
    <button
      type="button"
      className="pb-btn"
      aria-disabled={!canFill || undefined}
      aria-describedby={canFill ? undefined : "pe-fill-hint"}
      onClick={() => {
        if (canFill) props.onFill();
      }}
    >
      Fill {who} from selection
    </button>
  );

  if (pad === null) {
    return (
      <div className="pe" aria-label={`${who} editor`} role="group">
        <p className="pe-title">
          <span className="pe-key" aria-hidden="true">
            {key}
          </span>{" "}
          {who} is empty.
        </p>
        <div className="pe-actions">
          {fillButton}
          {canFill ? null : (
            <span className="pe-hint" id="pe-fill-hint">
              {PAD_EMPTY_HINT}
            </span>
          )}
        </div>
      </div>
    );
  }

  const s = pad.settings;
  const len = Math.max(pad.slice.end, laneLength(pad.slice.lane, pad.slice.record));
  const timeSpec = { name: "time", min: 0, max: Math.max(len, MIN_PAD_SLICE), unit: "s", scale: "linear" as const, integer: false };
  const knob = (k: PadNumberSetting) => (
    <Knob
      key={k}
      label={`${who} ${CAPTION[k].toLowerCase()}`}
      caption={CAPTION[k]}
      spec={SPEC(k)}
      value={s[k]}
      onChange={(v) => props.onSetting(k, v)}
    />
  );
  const times = (start: number, end: number): void => {
    const err = props.onSliceTimes(start, end);
    setNote(err ?? "");
  };

  return (
    <div className="pe" role="group" aria-label={`${who} editor`}>
      <div className="pe-title-row">
        <span className="pe-key" aria-hidden="true">
          {key}
        </span>
        {labelDraft === null ? (
          <button type="button" className="pe-label" onClick={() => setLabelDraft(pad.label)} aria-label={`${who} label: ${pad.label}. Rename`}>
            {pad.label}
          </button>
        ) : (
          <form
            className="pe-label-form"
            onSubmit={(e) => {
              e.preventDefault();
              const err = props.onLabel(labelDraft);
              if (err === null) setLabelDraft(null);
              setNote(err ?? "");
            }}
          >
            <label className="pb-field">
              <span>{who} label</span>
              <input value={labelDraft} maxLength={40} onChange={(e) => setLabelDraft(e.currentTarget.value)} />
            </label>
            <button type="submit" className="pb-btn">
              Save label
            </button>
          </form>
        )}
        <span className="pe-source">
          {laneName(pad.slice.lane, pad.slice.record)} · {pad.slice.start.toFixed(2)} to {pad.slice.end.toFixed(2)} s
        </span>
      </div>
      <div className="pe-groups">
        <KnobGroup title="Slice">
          <Knob
            label={`${who} start`}
            caption="Start"
            spec={timeSpec}
            value={pad.slice.start}
            onChange={(v) => times(v, pad.slice.end)}
          />
          <Knob label={`${who} end`} caption="End" spec={timeSpec} value={pad.slice.end} onChange={(v) => times(pad.slice.start, v)} />
        </KnobGroup>
        <KnobGroup title="Tone">
          {knob("pitch")}
          {knob("gainDb")}
          {knob("cutoffHz")}
          {knob("warblePct")}
        </KnobGroup>
        <KnobGroup title="Envelope">
          {knob("attackMs")}
          {knob("releaseMs")}
        </KnobGroup>
      </div>
      <div className="pe-toggles" role="group" aria-label={`${who} play mode`}>
        {PAD_MODES.map((m) => (
          <button key={m} type="button" className="pb-chip" aria-pressed={s.mode === m} onClick={() => props.onSetting("mode", m)}>
            {MODE_TEXT[m]}
          </button>
        ))}
        <button type="button" className="pb-chip" aria-pressed={s.reverse} onClick={() => props.onSetting("reverse", !s.reverse)}>
          Reverse
        </button>
        <label className="pb-field pe-choke">
          <span>Choke group</span>
          <select
            value={s.choke === null ? "none" : String(s.choke)}
            onChange={(e) => {
              const v = e.currentTarget.value;
              props.onSetting("choke", (v === "none" ? null : Number(v)) as ChokeGroup);
            }}
          >
            <option value="none">None</option>
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="3">3</option>
            <option value="4">4</option>
          </select>
        </label>
      </div>
      <div className="pe-actions">
        <button type="button" className="pb-btn" onClick={props.onPreview}>
          Preview {who}
        </button>
        {fillButton}
        <button type="button" className="pb-btn" onClick={props.onClear}>
          Clear {who}
        </button>
        {canFill ? null : (
          <span className="pe-hint" id="pe-fill-hint">
            {PAD_EMPTY_HINT}
          </span>
        )}
      </div>
      <p className="pe-note" role="status">
        {note}
      </p>
    </div>
  );
}
