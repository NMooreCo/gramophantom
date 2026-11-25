// Peak meter frame clock for the Mixing_Desk (R11.1 to R11.6, R11.13, R11.14).
// Touches no DOM and no AudioContext: the frame clock, the time and the analyser reads are all injected.

import { METER_CLEAR, meterStep, type MeterState } from "../audio/meterMath.js";

export interface MeterClockDeps {
  /** requestAnimationFrame */
  request(cb: (ms: number) => void): number;
  /** cancelAnimationFrame */
  cancel(id: number): void;
  /** performance.now */
  now(): number;
}

/** Reads the current peak (linear) into `buffer`, or says the meter cannot be read. */
export interface MeterReader {
  read(buffer: Float32Array): number | "unavailable";
}

export interface MeterSink {
  set(db: number, over: boolean): void;
  unavailable(): void;
  /**
   * The meter has stopped (stopped, hidden, cleared by dispose): there is no reading. Different from `set(-Infinity, ...)`,
   * which is a real silent frame while playing. Optional so a sink that only draws frames still works.
   */
  idle?(): void;
}

export interface MeterClock {
  /**
   * Adds a meter. `disconnect` (optional) is the caller's analyser teardown; it runs once, on the returned remove
   * function, when the same key is added again, or on dispose. Returns the remove function.
   */
  add(key: string, reader: MeterReader, sink: MeterSink, disconnect?: () => void): () => void;
  /** "Clear over" (R11.9): drops the held over mark and level for this key. Does nothing for an unknown key. */
  clear(key: string): void;
  /** Runs only while playing && shown && visible. */
  setRunning(playing: boolean, shown: boolean, visible: boolean): void;
  dispose(): void;
}

/** Samples per read. 2048 is 42.7 ms at 48 kHz, so a 24 fps frame still sees every sample. */
export const METER_WINDOW = 2048;

interface Entry {
  readonly reader: MeterReader;
  readonly sink: MeterSink;
  readonly disconnect: (() => void) | undefined;
  state: MeterState;
  failed: boolean;
  active: boolean;
}

function safely(fn: (() => void) | undefined): void {
  if (!fn) return;
  try {
    fn();
  } catch {
    /* a teardown that throws must not stop the others */
  }
}

export function createMeterClock(deps: MeterClockDeps): MeterClock {
  const entries = new Map<string, Entry>();
  const buffer = new Float32Array(METER_WINDOW); // shared by every read; never reallocated
  let running = false;
  let pending: number | null = null;
  let disposed = false;

  function retire(entry: Entry): void {
    entry.active = false;
    safely(entry.disconnect);
  }

  function silence(entry: Entry): void {
    entry.state = METER_CLEAR;
    if (entry.failed) return; // keeps showing "Meter unavailable"
    safely(() => entry.sink.set(METER_CLEAR.db, METER_CLEAR.over));
  }

  function idle(entry: Entry): void {
    silence(entry);
    if (entry.failed) return;
    safely(() => entry.sink.idle?.());
  }

  function fail(entry: Entry): void {
    if (entry.failed) return;
    entry.failed = true;
    entry.state = METER_CLEAR;
    safely(() => entry.sink.unavailable());
  }

  function frame(): void {
    pending = null;
    if (!running || disposed) return;
    const nowMs = deps.now();
    for (const entry of Array.from(entries.values())) {
      if (!entry.active || entry.failed) continue;
      let peak: number | "unavailable";
      try {
        peak = entry.reader.read(buffer);
      } catch {
        fail(entry);
        continue;
      }
      if (peak === "unavailable") {
        fail(entry);
        continue;
      }
      entry.state = meterStep(entry.state, peak, nowMs);
      const { db, over } = entry.state;
      safely(() => entry.sink.set(db, over));
    }
    if (running && !disposed && pending === null) pending = deps.request(frame);
  }

  function cancelPending(): void {
    if (pending !== null) {
      const id = pending;
      pending = null;
      deps.cancel(id);
    }
  }

  return {
    add(key, reader, sink, disconnect) {
      const old = entries.get(key);
      if (old) retire(old);
      const entry: Entry = { reader, sink, disconnect, state: METER_CLEAR, failed: false, active: true };
      if (disposed) {
        retire(entry);
        return () => undefined;
      }
      entries.set(key, entry);
      return () => {
        if (!entry.active) return;
        retire(entry);
        if (entries.get(key) === entry) entries.delete(key);
      };
    },

    clear(key) {
      const entry = entries.get(key);
      if (entry === undefined || !entry.active) return;
      silence(entry);
    },

    setRunning(playing, shown, visible) {
      if (disposed) return;
      const next = playing && shown && visible;
      if (next === running) return;
      running = next;
      if (next) {
        if (pending === null) pending = deps.request(frame);
        return;
      }
      cancelPending();
      for (const entry of entries.values()) idle(entry);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      running = false;
      cancelPending();
      for (const entry of entries.values()) {
        idle(entry);
        retire(entry);
      }
      entries.clear();
    },
  };
}
