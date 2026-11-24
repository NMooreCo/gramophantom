// Peak decoding and wavesurfer glue. Engine file: may touch OfflineAudioContext
// and wavesurfer. The turntable passes its streaming media element; the chop
// card passes decoded samples of a Track.

import WaveSurfer from "wavesurfer.js";
import { peaksOf } from "../audio/peaks.js";

const DECODE_RATE = 44100;
/** Peak buckets per waveform. Enough for a wide canvas, small to store. */
export const DEFAULT_BUCKETS = 1000;

export interface WaveformStyle {
  height?: number;
  waveColor?: string;
  progressColor?: string;
  cursorColor?: string;
  buckets?: number;
  /** Draw rounded bars instead of a filled outline. */
  bars?: boolean;
}

export interface WaveformHandle {
  readonly ws: WaveSurfer;
  /** Remove listeners, abort a pending fetch and destroy wavesurfer. Safe to call twice. */
  destroy(): void;
}

function create(container: HTMLElement, style: WaveformStyle, media?: HTMLMediaElement): WaveSurfer {
  return WaveSurfer.create({
    container,
    ...(media ? { media } : {}),
    interact: false,
    normalize: true,
    height: style.height ?? 64,
    ...(style.waveColor ? { waveColor: style.waveColor } : {}),
    ...(style.progressColor ? { progressColor: style.progressColor } : {}),
    ...(style.cursorColor ? { cursorColor: style.cursorColor } : {}),
    ...(style.bars ? { barWidth: 3, barGap: 2, barRadius: 2 } : {}),
  });
}

/** Fetch a file at low priority and decode it with an offline context. */
export async function decodeFile(url: string, signal?: AbortSignal): Promise<AudioBuffer> {
  const init: RequestInit & { priority?: "low" | "high" | "auto" } = { priority: "low" };
  if (signal) init.signal = signal;
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`waveform fetch failed: ${res.status}`);
  const bytes = await res.arrayBuffer();
  return new OfflineAudioContext(1, 1, DECODE_RATE).decodeAudioData(bytes);
}

/** Mix to mono peaks: the largest absolute value across channels per bucket. */
export function peaksOfBuffer(buffer: AudioBuffer, buckets = DEFAULT_BUCKETS): number[] {
  let out = peaksOf(buffer.getChannelData(0), buckets);
  for (let c = 1; c < buffer.numberOfChannels; c++) {
    const next = peaksOf(buffer.getChannelData(c), buckets);
    out = out.map((v, i) => Math.max(v, next[i] ?? 0));
  }
  return out;
}

/**
 * Turntable waveform. `el` already has its `src` and streams; wavesurfer is
 * created with `media: el` and so never fetches for playback. After the first
 * `playing` or `canplaythrough` event the file is fetched once more, decoded,
 * reduced to peaks and drawn with `ws.load(url, [peaks], duration)`.
 * A failure leaves the waveform empty; playback is unaffected.
 */
export function attachWaveform(
  el: HTMLMediaElement,
  container: HTMLElement,
  url: string,
  style: WaveformStyle = {},
): WaveformHandle {
  const ws = create(container, style, el);
  const abort = new AbortController();
  let started = false;
  let destroyed = false;

  const start = (): void => {
    if (started || destroyed) return;
    started = true;
    el.removeEventListener("playing", start);
    el.removeEventListener("canplaythrough", start);
    void (async () => {
      try {
        const buffer = await decodeFile(url, abort.signal);
        if (destroyed) return;
        await ws.load(url, [peaksOfBuffer(buffer, style.buckets)], buffer.duration);
      } catch {
        // Aborted, offline or undecodable: the waveform stays blank.
      }
    })();
  };

  if (el.readyState >= 4 || !el.paused) start();
  else {
    el.addEventListener("playing", start);
    el.addEventListener("canplaythrough", start);
  }

  return {
    ws,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      el.removeEventListener("playing", start);
      el.removeEventListener("canplaythrough", start);
      abort.abort();
      ws.destroy();
    },
  };
}

/**
 * Chop card waveform. Draws an already decoded Track buffer with no media
 * element: `ws.load("", [peaks], duration)`.
 */
export function drawBuffer(
  container: HTMLElement,
  buffer: AudioBuffer,
  style: WaveformStyle = {},
): WaveformHandle {
  const ws = create(container, style);
  let destroyed = false;
  void ws.load("", [peaksOfBuffer(buffer, style.buckets)], buffer.duration).catch(() => {});
  return {
    ws,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      ws.destroy();
    },
  };
}
