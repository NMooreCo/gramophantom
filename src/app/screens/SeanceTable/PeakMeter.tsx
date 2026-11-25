import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { LEVEL_FLOOR, LEVEL_MAX } from "../../audio/deskModel.js";
import { formatLevel, levelWords } from "../../audio/deskText.js";
import { barFraction } from "../../audio/meterMath.js";
import type { MeterSink } from "../../engine/meterClock.js";
import "./mixpanel.css";

// A peak meter (Requirement 11): role="meter" with a bar, a dB text value, an "over" mark with "Clear over",
// and "Meter unavailable". The engine's frame clock calls the sink about 60 times a second, so the sink writes
// the DOM through refs and a `--meter-level` custom property and causes no React render. The bar has no
// transition, so reduced motion needs no special case. `aria-valuenow` and `aria-valuetext` change at most
// once per second, so a screen reader is not interrupted on each frame.

/** The shortest time between two writes of `aria-valuenow`, in ms (R11.10). */
export const ARIA_METER_MS = 1000;

export const METER_UNAVAILABLE_TEXT = "Meter unavailable";

/** The readout while stopped, before the first frame, or after the sink was silenced: an em dash, "no reading". */
export const METER_IDLE_TEXT = "\u2014";
export const METER_IDLE_WORDS = "no reading";

export interface PeakMeterProps {
  /** The Track's name, for the accessible name "Voice peak". */
  name: string;
  /**
   * Attaches the meter's sink to the engine and returns the detach function. Absent: the meter shows silence.
   * Called again only when this function changes.
   */
  watch?: (sink: MeterSink) => () => void;
  /** The engine's "Clear over": the frame clock holds the mark, so it has to be told. */
  onClearOver?: () => void;
  /** The clock for the `aria-valuenow` throttle; `performance.now` by default. */
  now?: () => number;
}

function ariaOf(db: number, over: boolean): { now: string; text: string } {
  const rounded = Number.isFinite(db) ? Math.round(db * 10) / 10 : Number.NEGATIVE_INFINITY;
  const now = Number.isFinite(rounded) ? Math.min(LEVEL_MAX, Math.max(LEVEL_FLOOR, rounded)) : LEVEL_FLOOR;
  return { now: String(now), text: over ? `${levelWords(rounded)}, over` : levelWords(rounded) };
}

/** The parts of an element the meter writes; a test can pass a plain object. */
export interface MeterEl {
  textContent: string | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
}
export interface MeterBinding {
  meter: MeterEl & { style: { getPropertyValue(n: string): string; setProperty(n: string, v: string): void } };
  value: { textContent: string | null };
  overRow: { dataset: Record<string, string | undefined> };
}

/** Writes sink calls to the meter elements. The aria attributes change at most once per second, with a trailing write. */
export function bindMeterSink({ meter, value, overRow }: MeterBinding, clock: () => number): { sink: MeterSink; dispose: () => void } {
  let lastAriaMs = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { now: string; text: string } | null = null;
  let shownText = value.textContent ?? "";
  let shownLevel = meter.style.getPropertyValue("--meter-level");

  const writeAria = (): void => {
    if (pending === null) return;
    if (meter.getAttribute("aria-valuenow") !== pending.now) meter.setAttribute("aria-valuenow", pending.now);
    if (meter.getAttribute("aria-valuetext") !== pending.text) meter.setAttribute("aria-valuetext", pending.text);
    pending = null;
    lastAriaMs = clock();
  };
  const queueAria = (next: { now: string; text: string }): void => {
    pending = next;
    const wait = ARIA_METER_MS - (clock() - lastAriaMs);
    if (wait <= 0) {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      writeAria();
    } else if (timer === null) {
      timer = setTimeout(() => {
        timer = null;
        writeAria();
      }, wait);
    }
  };
  const show = (text: string, level: number, over: boolean): void => {
    if (text !== shownText) {
      value.textContent = text;
      shownText = text;
    }
    const lv = String(level);
    if (lv !== shownLevel) {
      meter.style.setProperty("--meter-level", lv);
      shownLevel = lv;
    }
    const flag = over ? "true" : "false";
    if (overRow.dataset["shown"] !== flag) overRow.dataset["shown"] = flag;
  };

  const sink: MeterSink = {
    set(db, over) {
      show(formatLevel(db), barFraction(db), over);
      queueAria(ariaOf(db, over));
    },
    idle() {
      show(METER_IDLE_TEXT, 0, false);
      queueAria({ now: String(LEVEL_FLOOR), text: METER_IDLE_WORDS });
    },
    unavailable() {
      show(METER_UNAVAILABLE_TEXT, 0, false);
      queueAria({ now: String(LEVEL_FLOOR), text: METER_UNAVAILABLE_TEXT });
    },
  };
  return { sink, dispose: () => { if (timer !== null) clearTimeout(timer); timer = null; } };
}

export function PeakMeter({ name, watch, onClearOver, now = () => performance.now() }: PeakMeterProps) {
  const meterRef = useRef<HTMLDivElement | null>(null);
  const valueRef = useRef<HTMLSpanElement | null>(null);
  const overRef = useRef<HTMLDivElement | null>(null);
  const clockRef = useRef(now);
  clockRef.current = now;
  const clearRef = useRef(onClearOver);
  clearRef.current = onClearOver;

  useEffect(() => {
    const meter = meterRef.current;
    const value = valueRef.current;
    const overRow = overRef.current;
    if (!watch || meter === null || value === null || overRow === null) return;
    const bound = bindMeterSink({ meter, value, overRow }, () => clockRef.current());
    const detach = watch(bound.sink);
    return () => {
      detach();
      bound.dispose();
    };
  }, [watch]);

  return (
    <div className="mx-meter">
      <div
        ref={meterRef}
        className="mx-meter-bar"
        role="meter"
        aria-label={`${name} peak`}
        aria-valuemin={LEVEL_FLOOR}
        aria-valuemax={LEVEL_MAX}
        aria-valuenow={LEVEL_FLOOR}
        aria-valuetext={METER_IDLE_WORDS}
        style={{ "--meter-level": 0 } as CSSProperties}
      >
        <span className="mx-meter-fill" aria-hidden="true" />
      </div>
      <span className="mx-meter-readout" aria-hidden="true">
        <span className="mx-meter-caption">peak</span>
        <span ref={valueRef} className="mx-meter-value">
          {METER_IDLE_TEXT}
        </span>
      </span>
      <div ref={overRef} className="mx-over-row" data-shown="false">
        <span className="mx-over">over</span>
        <button
          type="button"
          className="mx-btn mx-clear"
          aria-label={`Clear over, ${name}`}
          onClick={() => {
            const row = overRef.current;
            if (row !== null) row.dataset["shown"] = "false";
            clearRef.current?.();
          }}
        >
          Clear over
        </button>
      </div>
    </div>
  );
}
