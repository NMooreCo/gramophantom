// The pure mapping between a setting and its Knob (the-program R25). No DOM, no clock.
// One table serves Patch settings and Pad_Settings: the unit and scale come from the setting's name.

export type KnobScaleKind = "linear" | "log";

export interface KnobSpec {
  name: string;
  min: number;
  max: number;
  unit: string;
  scale: KnobScaleKind;
  integer: boolean;
}

export interface RangeLike {
  min: number;
  max: number;
  integer?: boolean;
}

const UNITS: readonly (readonly [RegExp, string])[] = [
  [/Hz$/, "Hz"],
  [/Ms$/, "ms"],
  [/Sec$/, "s"],
  [/Pct$/, "%"],
  [/Cents$/, "cents"],
  [/Db$/, "dB"],
  [/^pitch$/, "st"],
];

/** A range of integers 0..1 is a toggle, not a Knob. */
export function isToggleRange(r: RangeLike): boolean {
  return r.integer === true && r.min === 0 && r.max === 1;
}

export function knobSpecFromRange(name: string, r: RangeLike): KnobSpec {
  const unit = UNITS.find(([re]) => re.test(name))?.[1] ?? "";
  const scale: KnobScaleKind = (unit === "Hz" || unit === "ms") && r.min > 0 ? "log" : "linear";
  return { name, min: r.min, max: r.max, unit, scale, integer: r.integer === true || name === "pitch" };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function clampValue(spec: KnobSpec, v: number): number {
  const c = clamp(Number.isFinite(v) ? v : spec.min, spec.min, spec.max);
  return spec.integer ? Math.round(c) : c;
}

/** 0..1 for a value. */
export function positionOf(spec: KnobSpec, value: number): number {
  const v = clampValue(spec, value);
  if (spec.max === spec.min) return 0;
  if (spec.scale === "log") return Math.log(v / spec.min) / Math.log(spec.max / spec.min);
  return (v - spec.min) / (spec.max - spec.min);
}

/** The value at a position 0..1. */
export function valueAt(spec: KnobSpec, position: number): number {
  const p = clamp(Number.isFinite(position) ? position : 0, 0, 1);
  const raw = spec.scale === "log" ? spec.min * (spec.max / spec.min) ** p : spec.min + p * (spec.max - spec.min);
  return clampValue(spec, raw);
}

export type KnobKey = "ArrowUp" | "ArrowRight" | "ArrowDown" | "ArrowLeft" | "PageUp" | "PageDown" | "Home" | "End";
export const KNOB_KEYS: readonly KnobKey[] = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft", "PageUp", "PageDown", "Home", "End"];

/** Steps of one hundredth (arrows) and one tenth (Page keys) of the Knob's travel; integers move at least 1. */
export function keyStep(spec: KnobSpec, value: number, key: KnobKey): number {
  if (key === "Home") return spec.min;
  if (key === "End") return spec.max;
  const dir = key === "ArrowUp" || key === "ArrowRight" || key === "PageUp" ? 1 : -1;
  const big = key === "PageUp" || key === "PageDown";
  const pos = positionOf(spec, value);
  let next = valueAt(spec, pos + dir * (big ? 0.1 : 0.01));
  if (spec.integer && next === clampValue(spec, value)) next = clampValue(spec, value + dir * (big ? 10 : 1));
  return next;
}

function trimNumber(n: number, digits: number): string {
  const s = n.toFixed(digits);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

/** Text for aria-valuetext and the readout, for example "6.2 kHz", "+3 st", "-2 dB", "120 ms". */
export function formatValue(spec: KnobSpec, value: number): string {
  const v = clampValue(spec, value);
  const sign = spec.unit === "st" || spec.unit === "dB" || spec.unit === "cents" ? (v > 0 ? "+" : v < 0 ? "−" : "") : "";
  const abs = sign === "" ? v : Math.abs(v);
  if (spec.unit === "Hz" && abs >= 1000) return `${sign}${trimNumber(abs / 1000, 1)} kHz`;
  // Seconds keep two decimals (a slice boundary needs them); other units get fewer as they grow.
  const digits = spec.integer ? 0 : spec.unit === "s" ? 2 : abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  const num = sign === "" && v < 0 ? `−${trimNumber(-v, digits)}` : `${sign}${trimNumber(abs, digits)}`;
  return spec.unit === "" ? num : spec.unit === "%" ? `${num} %` : `${num} ${spec.unit}`;
}

/** Typed entry: a number, optionally with the unit (and "k" for kHz). Null when it is not a number in range. */
export function parseTyped(spec: KnobSpec, text: string): number | null {
  const t = text.trim().replace(/[\u2212\u2013]/g, "-").replace(/,/g, ".");
  const m = /^([+-]?\d+(?:\.\d+)?|[+-]?\.\d+)\s*(k?)\s*([a-z%]*)$/i.exec(t);
  if (m === null) return null;
  let n = Number(m[1]);
  if ((m[2] ?? "").toLowerCase() === "k") n *= 1000;
  const unit = (m[3] ?? "").toLowerCase();
  if (unit !== "" && unit !== spec.unit.toLowerCase() && !(spec.unit === "Hz" && unit === "hz")) return null;
  if (!Number.isFinite(n) || n < spec.min || n > spec.max) return null;
  if (spec.integer && !Number.isInteger(n)) return null;
  return n;
}

/** The pointer's angle for a position: -135 to +135 degrees. */
export function angleOf(position: number): number {
  return -135 + 270 * clamp(position, 0, 1);
}
