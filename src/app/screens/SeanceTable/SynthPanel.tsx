// The synth panel: up to four parts per scene. Per part a patch chooser, volume, mute, chromatic,
// roll length, and one labelled control for every setting of the part's engine (read from RANGES).
// Presentational: everything comes in as props and goes out through callbacks. Names are text.

import { MAX_PARTS } from "../../audio/sceneModel.js";
import { resizeRoll, setSnapMode } from "../../audio/rollNotes.js";
import type { Bars, SynthPart } from "../../audio/rollNotes.js";
import type { LibraryEntry } from "../../audio/patchLibrary.js";
import type { RecordKey } from "../../audio/recordKey.js";
import { RANGES } from "../../audio/synthParams/ranges.js";
import { isToggleRange, knobSpecFromRange } from "../../audio/knobScale.js";
import { Knob, KnobGroup } from "../../components/Knob.js";
import type { ReactNode } from "react";
import type { EngineKind } from "../../audio/synthParams/types.js";
import "./synthpanel.css";

export interface SynthPanelProps {
  parts: readonly SynthPart[];
  library: readonly LibraryEntry[];
  selectedPart: number;
  recordKey: RecordKey | null;
  onAddPart: () => void;
  onRemovePart: (index: number) => void;
  onSelectPart: (index: number) => void;
  onChangePart: (index: number, part: SynthPart) => void;
  /** The whole params record of the selected part's current patch, with one value changed. */
  onChangeParams: (index: number, params: Record<string, number>) => void;
  announce: (text: string) => void;
}

const ENGINE_LABEL: Readonly<Record<EngineKind, string>> = {
  sampler: "Sampler",
  theremin: "Theremin",
  "music-box": "Music box",
  "parlour-organ": "Parlour organ",
  "ether-pad": "Ether pad",
  "upright-bass": "Upright bass",
};

/** the-program R25.1: the groups the Knobs are shown in. */
const ENVELOPE = new Set(["attackMs", "decayMs", "sustainPct", "releaseMs", "glideMs", "portamentoMs"]);
const FILTER = new Set(["cutoffHz", "resonanceDb", "sweepRateHz"]);
export function settingGroups(keys: readonly string[]): { title: string; keys: string[] }[] {
  const groups = [
    { title: "Tone", keys: keys.filter((k) => !ENVELOPE.has(k) && !FILTER.has(k)) },
    { title: "Envelope", keys: keys.filter((k) => ENVELOPE.has(k)) },
    { title: "Filter", keys: keys.filter((k) => FILTER.has(k)) },
  ];
  return groups.filter((g) => g.keys.length > 0);
}
/** The Knob caption: the label without its unit, which the value text carries. */
function knobCaption(key: string): string {
  return paramLabel(key).replace(/\s*\([^)]*\)\s*$/, "");
}

// Engines reuse the existing glow tokens; each is paired with the engine's name in text.
const ENGINE_GLOW: Readonly<Record<EngineKind, string>> = {
  sampler: "var(--glow-voice)",
  theremin: "var(--glow-instrument-piano)",
  "music-box": "var(--glow-instrument-guitar)",
  "parlour-organ": "var(--glow-band)",
  "ether-pad": "var(--glow-fallback-0)",
  "upright-bass": "var(--glow-instrument-bass-saxophone)",
};

const PARAM_LABEL: Readonly<Record<string, string>> = {
  source: "Source",
  attackMs: "Attack (ms)",
  decayMs: "Decay (ms)",
  sustainPct: "Sustain (%)",
  releaseMs: "Release (ms)",
  cutoffHz: "Cutoff (Hz)",
  resonanceDb: "Resonance (dB)",
  startSec: "Start (s)",
  endSec: "End (s)",
  loop: "Loop",
  glideMs: "Glide (ms)",
  warblePct: "Warble (%)",
  tuneToRecord: "Tune to the record",
  vibratoRateHz: "Vibrato rate (Hz)",
  vibratoDepthCents: "Vibrato depth (cents)",
  portamentoMs: "Portamento (ms)",
  fmRatio: "FM ratio (× pitch)",
  fmDepthPct: "FM depth (%)",
  detuneCents: "Detune (cents)",
  sweepRateHz: "Sweep rate (Hz)",
  subLevelPct: "Sub level (%)",
  pluckCutoffHz: "Pluck cutoff (Hz)",
};

const DRAWBAR_FOOTAGE: readonly string[] = ["16", "5⅓", "8", "4", "2⅔", "2", "1⅗", "1⅓", "1"];

function paramLabel(key: string): string {
  const drawbar = /^drawbar(\d)$/.exec(key);
  if (drawbar) {
    const n = Number(drawbar[1]);
    return `Drawbar ${n} (${DRAWBAR_FOOTAGE[n - 1] ?? "?"}′)`;
  }
  return PARAM_LABEL[key] ?? key;
}


const BARS: readonly Bars[] = [1, 2, 3, 4];

export function SynthPanel({
  parts,
  library,
  selectedPart,
  recordKey,
  onAddPart,
  onRemovePart,
  onSelectPart,
  onChangePart,
  onChangeParams,
  announce,
}: SynthPanelProps) {
  const full = parts.length >= MAX_PARTS;
  const index = Math.min(Math.max(selectedPart, 0), parts.length - 1);
  const part: SynthPart | undefined = parts[index];
  const entry = part ? library.find((e) => e.id === part.patchId) : undefined;
  const engine = entry?.patch.engine;
  const ranges = engine ? RANGES[engine] : undefined;

  const entryName = (id: string): string => library.find((e) => e.id === id)?.patch.name ?? "Missing patch";

  const add = (): void => {
    if (full) {
      announce("A scene holds 4 parts");
      return;
    }
    onAddPart();
  };

  const setParam = (key: string, value: number): void => {
    if (!entry) return;
    onChangeParams(index, { ...entry.patch.params, [key]: value });
  };

  const toggleChromatic = (p: SynthPart): void => {
    if (p.snapMode === "chromatic") {
      const { part: next, moved } = setSnapMode(p, "scale", recordKey);
      onChangePart(index, next);
      announce(`${moved} notes moved to the scale`);
    } else {
      onChangePart(index, { ...p, snapMode: "chromatic" });
      announce("Chromatic on");
    }
  };

  return (
    <section className="sp" aria-label="Synth parts">
      <div className="sp-bar" role="group" aria-label="Parts">
        {parts.map((p, i) => (
          <button
            type="button"
            key={i}
            className="sp-btn"
            aria-pressed={i === index}
            onClick={() => onSelectPart(i)}
          >
            {`Part ${i + 1}: ${entryName(p.patchId)}`}
          </button>
        ))}
        <button type="button" className="sp-btn" onClick={add}>
          Add part
        </button>
      </div>
      {full ? (
        <p className="sp-note" role="status">
          A scene holds 4 parts
        </p>
      ) : null}
      {parts.length === 0 ? <p className="sp-note">Add a part to play a spirit as an instrument.</p> : null}
      {recordKey === null ? <p className="sp-note">No key known for this record</p> : null}

      {part ? (
        <div className="sp-part" style={{ ["--sp-accent" as string]: engine ? ENGINE_GLOW[engine] : "var(--line)" }}>
          <p className="sp-engine">
            <span className="sp-dot" aria-hidden="true" />
            <span>{engine ? ENGINE_LABEL[engine] : "Unknown engine"}</span>
          </p>

          <div className="sp-row">
            <label className="sp-field">
              <span>Patch</span>
              <select
                className="sp-input"
                value={part.patchId}
                onChange={(e) => onChangePart(index, { ...part, patchId: e.currentTarget.value })}
              >
                {entry ? null : <option value={part.patchId}>Missing patch</option>}
                {library.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.factory ? `${e.patch.name} (factory)` : e.patch.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="sp-field">
              <span>Volume (0 to 100)</span>
              <input
                type="number"
                className="sp-input"
                min={0}
                max={100}
                step={1}
                value={part.volume}
                onChange={(e) => {
                  const v = e.currentTarget.valueAsNumber;
                  if (Number.isFinite(v)) onChangePart(index, { ...part, volume: Math.min(100, Math.max(0, v)) });
                }}
              />
            </label>

            <label className="sp-field">
              <span>Bars</span>
              <select
                className="sp-input"
                value={part.bars}
                onChange={(e) => onChangePart(index, resizeRoll(part, Number(e.currentTarget.value) as Bars))}
              >
                {BARS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className="sp-btn"
              aria-pressed={part.mute}
              onClick={() => onChangePart(index, { ...part, mute: !part.mute })}
            >
              Mute
            </button>
            <button
              type="button"
              className="sp-btn"
              aria-pressed={part.snapMode === "chromatic"}
              onClick={() => toggleChromatic(part)}
            >
              Chromatic
            </button>
            <button
              type="button"
              className="sp-btn"
              aria-pressed={part.followChords === true}
              onClick={() => {
                const on = part.followChords !== true;
                onChangePart(index, { ...part, followChords: on });
                announce(`Part ${index + 1} ${on ? "follows" : "no longer follows"} the chords`);
              }}
            >
              Follow chords
            </button>
            <button type="button" className="sp-btn" onClick={() => onRemovePart(index)}>
              Remove part
            </button>
          </div>

          {entry && ranges ? (
            <div className="sp-row sp-knobs" role="group" aria-label={`${entry.patch.name} settings`}>
              {settingGroups(Object.keys(ranges)).map((g) => (
                <KnobGroup key={g.title} title={g.title}>
                  {g.keys.map((key) => {
                    const range = ranges[key] as { min: number; max: number; integer?: boolean };
                    const label = paramLabel(key);
                    const value = entry.patch.params[key] ?? range.min;
                    let control: ReactNode;
                    if (key === "source") {
                      control = (
                        <label className="sp-field">
                          <span>{label}</span>
                          <select className="sp-input" value={value} onChange={(e) => setParam(key, Number(e.currentTarget.value))}>
                            <option value={0}>Phrase</option>
                            {Array.from({ length: 8 }, (_, i) => (
                              <option key={i + 1} value={i + 1}>{`Pad ${i + 1}`}</option>
                            ))}
                          </select>
                        </label>
                      );
                    } else if (isToggleRange(range)) {
                      control = (
                        <button type="button" className="sp-btn" aria-pressed={value === 1} onClick={() => setParam(key, value === 1 ? 0 : 1)}>
                          {label}
                        </button>
                      );
                    } else {
                      control = (
                        <Knob
                          label={`Part ${index + 1} ${knobCaption(key).toLowerCase()}`}
                          caption={knobCaption(key)}
                          spec={knobSpecFromRange(key, range)}
                          value={value}
                          onChange={(v) => setParam(key, v)}
                        />
                      );
                    }
                    return (
                      <div className="sp-setting" data-setting={key} key={key}>
                        {control}
                      </div>
                    );
                  })}
                </KnobGroup>
              ))}
            </div>          ) : null}
        </div>
      ) : null}
    </section>
  );
}
