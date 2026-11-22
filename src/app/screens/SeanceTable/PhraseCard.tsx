// Phrase card: pick a Track, drag out one phrase on its waveform, slice it into 8 pads.
// The regions plugin is loaded with a dynamic import so the main chunk never imports it.
// The card holds no audio: it calls onSlice and render, and the engine does the rest.

import { useCallback, useEffect, useRef, useState } from "react";
import type RegionsClass from "wavesurfer.js/dist/plugins/regions.js";
import type { Region } from "wavesurfer.js/dist/plugins/regions.js";
import { MIN_PHRASE_SECONDS, validatePhrase } from "../../audio/chop";
import type { PhraseSelection } from "../../audio/chop";
import type { WaveformHandle } from "../../engine/waveform";

type RegionsPlugin = InstanceType<typeof RegionsClass>;

export interface PhraseTrack {
  kind: string;
  label: string;
  /** Decoded Track audio, or null while it is still loading. */
  buffer: AudioBuffer | null;
}

export interface PhraseCardProps {
  tracks: readonly PhraseTrack[];
  /** Kind of the Track the pads are currently mapped to, if any. */
  sliced?: { kind: string; selection: PhraseSelection } | null;
  /** Changes whenever the Track's lock or the session tempo changes; triggers a debounced re-render. */
  renderKey?: string | number;
  /** A valid selection: replace the slices and the pad mapping. Called once per accepted press. */
  onSlice: (selection: PhraseSelection, kind: string) => void;
  /**
   * Pre-render the 8 pad buffers. Called at most once at a time, 250 ms after the last request.
   * `signal.aborted` becomes true when a newer request or a new phrase makes this one stale.
   */
  render?: (selection: PhraseSelection, kind: string, signal: AbortSignal) => Promise<void>;
  /** Test seam: supplies the regions plugin instead of the dynamic import. */
  loadRegions?: () => Promise<{ create: () => RegionsPlugin }>;
  debounceMs?: number;
}

export const TOO_SHORT_MESSAGE = "The phrase must be at least 80 ms long.";
const INVALID_MESSAGE = "Start must be before end, and both must be inside the Track.";
const REGION_COLOR = "rgba(232, 180, 90, 0.3)";

const fmt = (n: number): string => (Math.round(n * 1000) / 1000).toString();

async function defaultLoadRegions(): Promise<{ create: () => RegionsPlugin }> {
  const mod = await import("wavesurfer.js/plugins/regions");
  return mod.default as unknown as { create: () => RegionsPlugin };
}

export function PhraseCard({
  tracks,
  sliced = null,
  renderKey,
  onSlice,
  render,
  loadRegions = defaultLoadRegions,
  debounceMs = 250,
}: PhraseCardProps) {
  const ready = tracks.filter((t) => t.buffer !== null);
  const [kind, setKind] = useState<string>(ready[0]?.kind ?? "");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const track = ready.find((t) => t.kind === kind) ?? null;
  const box = useRef<HTMLDivElement>(null);
  const regionsRef = useRef<RegionsPlugin | null>(null);
  const regionRef = useRef<Region | null>(null);

  // Scheduler: debounce, one render in flight, stale ones dropped.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const pending = useRef<{ sel: PhraseSelection; kind: string } | null>(null);
  const renderRef = useRef(render);
  renderRef.current = render;
  const onSliceRef = useRef(onSlice);
  onSliceRef.current = onSlice;

  const pump = useCallback((): void => {
    if (inFlight.current || !pending.current || !renderRef.current) return;
    const job = pending.current;
    pending.current = null;
    const ctl = new AbortController();
    inFlight.current = ctl;
    setBusy(true);
    renderRef
      .current(job.sel, job.kind, ctl.signal)
      .catch(() => {})
      .finally(() => {
        inFlight.current = null;
        if (pending.current) pump();
        else setBusy(false);
      });
  }, []);

  const schedule = useCallback(
    (sel: PhraseSelection, k: string): void => {
      pending.current = { sel, kind: k };
      inFlight.current?.abort(); // the running render is now stale
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        pump();
      }, debounceMs);
    },
    [debounceMs, pump],
  );

  // Re-render the mapped phrase when the lock or the tempo changes.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (sliced) schedule(sliced.selection, sliced.kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderKey]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      inFlight.current?.abort();
      pending.current = null;
    },
    [],
  );

  // Keep the picked kind valid as Tracks arrive.
  useEffect(() => {
    if (!ready.some((t) => t.kind === kind)) setKind(ready[0]?.kind ?? "");
  }, [ready, kind]);

  // Waveform and the single region for the picked Track.
  const buffer = track?.buffer ?? null;
  useEffect(() => {
    const el = box.current;
    setStart("");
    setEnd("");
    setError(null);
    if (!el || !buffer) return undefined;
    let cancelled = false;
    let handle: WaveformHandle | null = null;
    const offs: Array<() => void> = [];

    void Promise.all([import("../../engine/waveform.js"), loadRegions()]).then(([{ drawBuffer }, Regions]) => {
      if (cancelled) return;
      handle = drawBuffer(el, buffer, { height: 80 });
      const regions = Regions.create();
      handle.ws.registerPlugin(regions);
      regionsRef.current = regions;
      regions.enableDragSelection({ color: REGION_COLOR });

      const mirror = (r: Region): void => {
        setStart(fmt(r.start));
        setEnd(fmt(r.end));
        setError(null);
      };
      offs.push(
        regions.on("region-created", (r: Region) => {
          // One region only: a new drag replaces the old one.
          if (regionRef.current && regionRef.current !== r) regionRef.current.remove();
          regionRef.current = r;
          mirror(r);
        }),
        regions.on("region-updated", (r: Region) => {
          if (r === regionRef.current) mirror(r);
        }),
        regions.on("region-removed", (r: Region) => {
          if (r === regionRef.current) regionRef.current = null;
        }),
      );
    });

    return () => {
      cancelled = true;
      for (const off of offs) off();
      regionRef.current = null;
      regionsRef.current = null;
      handle?.destroy();
    };
  }, [buffer, loadRegions]);

  // Numeric fields drive the region: the keyboard and screen-reader path.
  const applyFields = (nextStart: string, nextEnd: string): void => {
    const s = Number(nextStart);
    const e = Number(nextEnd);
    if (nextStart.trim() === "" || nextEnd.trim() === "" || !Number.isFinite(s) || !Number.isFinite(e)) return;
    const max = buffer?.duration ?? Infinity;
    if (s < 0 || e > max || e < s) return;
    const regions = regionsRef.current;
    if (!regions) return;
    if (regionRef.current) regionRef.current.setOptions({ start: s, end: e });
    else regionRef.current = regions.addRegion({ start: s, end: e, color: REGION_COLOR });
  };

  const onStart = (v: string): void => {
    setStart(v);
    applyFields(v, end);
  };
  const onEnd = (v: string): void => {
    setEnd(v);
    applyFields(start, v);
  };

  const slice = (): void => {
    const sel: PhraseSelection = { start: Number(start), end: Number(end) };
    if (start.trim() === "" || end.trim() === "" || !kind) {
      setError("Drag across the waveform, or fill in Start and End.");
      return;
    }
    const result = validatePhrase(sel);
    if (!result.ok) {
      setError(result.reason === "too-short" ? TOO_SHORT_MESSAGE : INVALID_MESSAGE);
      return; // changes nothing
    }
    if (buffer && sel.end > buffer.duration + 1e-9) {
      setError(INVALID_MESSAGE);
      return;
    }
    setError(null);
    // Replacing the phrase drops any render still queued or running for the old one.
    pending.current = null;
    inFlight.current?.abort();
    if (timer.current) clearTimeout(timer.current);
    onSliceRef.current(sel, kind);
    schedule(sel, kind);
  };

  if (ready.length === 0) {
    return (
      <section className="st-phrase" aria-label="Phrase">
        <h3 className="st-phrase-title">Phrase</h3>
        <p className="st-phrase-note">
          {tracks.length > 0 ? "Choose a track, then drag across its waveform to pick a phrase." : "No tracks to chop yet."}
        </p>
      </section>
    );
  }

  return (
    <section className="st-phrase" aria-label="Phrase" aria-busy={busy}>
      <h3 className="st-phrase-title">Phrase</h3>
      <div className="st-phrase-row">
        <label className="st-phrase-field">
          <span>Track</span>
          <select className="st-phrase-select" value={kind} onChange={(e) => setKind(e.target.value)}>
            {ready.map((t) => (
              <option key={t.kind} value={t.kind}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="st-phrase-wave" ref={box} role="img" aria-label={`Waveform of ${track?.label ?? "the Track"}. Drag to choose a phrase, or use the fields below.`} />
      <div className="st-phrase-row">
        <label className="st-phrase-field">
          <span>Start (s)</span>
          <input
            className="st-phrase-input"
            type="number"
            inputMode="decimal"
            min={0}
            max={buffer ? fmt(buffer.duration) : undefined}
            step="0.01"
            value={start}
            onChange={(e) => onStart(e.target.value)}
          />
        </label>
        <label className="st-phrase-field">
          <span>End (s)</span>
          <input
            className="st-phrase-input"
            type="number"
            inputMode="decimal"
            min={0}
            max={buffer ? fmt(buffer.duration) : undefined}
            step="0.01"
            value={end}
            onChange={(e) => onEnd(e.target.value)}
          />
        </label>
        <button type="button" className="st-phrase-slice" onClick={slice}>
          Slice into pads
        </button>
      </div>
      <p className="st-phrase-hint">A phrase is at least {Math.round(MIN_PHRASE_SECONDS * 1000)} ms.</p>
      <p className="st-phrase-error" role="alert">
        {error ?? ""}
      </p>
    </section>
  );
}
