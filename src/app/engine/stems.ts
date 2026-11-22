// Fetches and decodes the stems of a record's Tracks. Part of the lazy séance-table chunk.
// Decoding happens at 44,100 Hz, the room context's rate, so the stretcher (which reads typed
// arrays at its context's rate) does not play 48 kHz files fast. Nothing here plays audio.

import type { StemSource, Track } from "../lib/seance.js";

/** How many Tracks load at once. */
export const MAX_CONCURRENT_LOADS = 3;
/** The rate every stem is decoded at; the room context runs at the same rate. */
export const DECODE_SAMPLE_RATE = 44100;

export type FetchFn = (url: string, init?: { signal?: AbortSignal }) => Promise<Pick<Response, "ok" | "status" | "arrayBuffer">>;
export type DecodeFn = (data: ArrayBuffer) => Promise<AudioBuffer>;

export type StemResult =
  | { kind: string; status: "ready"; buffer: AudioBuffer; format: "wav" | "mp3" }
  | { kind: string; status: "unavailable" };

export interface LoadStemsOptions {
  signal?: AbortSignal;
  fetch?: FetchFn;
  decode?: DecodeFn;
  concurrency?: number;
  /** Called as each Track settles, so the table can update that row while others still load. */
  onSettled?: (result: StemResult) => void;
}

/** `mp3` if listed (smaller to download), else `wav`; null when neither is listed. */
export function pickSource(sources: readonly StemSource[]): StemSource | null {
  return sources.find((s) => s.format === "mp3") ?? sources.find((s) => s.format === "wav") ?? null;
}

/** Decodes with a throwaway OfflineAudioContext: no running context needed, nothing plays. */
export const defaultDecode: DecodeFn = (data) =>
  new OfflineAudioContext(2, 1, DECODE_SAMPLE_RATE).decodeAudioData(data);

const defaultFetch: FetchFn = (url, init) => fetch(url, init);

/** A copy of each channel, safe to post to (and transfer into) the worklet. */
export function channelCopies(buffer: AudioBuffer): Float32Array[] {
  const copies: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) copies.push(buffer.getChannelData(c).slice());
  return copies;
}

async function loadOne(track: Track, opts: LoadStemsOptions): Promise<StemResult> {
  const unavailable: StemResult = { kind: track.kind, status: "unavailable" };
  const source = pickSource(track.sources);
  if (source === null) return unavailable;
  try {
    const res = await (opts.fetch ?? defaultFetch)(source.url, { signal: opts.signal });
    if (!res.ok) return unavailable;
    const data = await res.arrayBuffer();
    const buffer = await (opts.decode ?? defaultDecode)(data);
    return { kind: track.kind, status: "ready", buffer, format: source.format };
  } catch {
    return unavailable;
  }
}

/**
 * Loads every Track, at most `concurrency` (default 3) at a time. A failed fetch or decode makes
 * that Track `unavailable` and the others continue. Results come back in Track order. Aborting
 * the signal makes the Tracks still in flight unavailable and starts no further ones.
 */
export async function loadStems(tracks: readonly Track[], opts: LoadStemsOptions = {}): Promise<StemResult[]> {
  const results: StemResult[] = new Array<StemResult>(tracks.length);
  const limit = Math.max(1, Math.floor(opts.concurrency ?? MAX_CONCURRENT_LOADS));
  let next = 0;
  async function worker(): Promise<void> {
    while (next < tracks.length) {
      const i = next++;
      const track = tracks[i] as Track;
      const result: StemResult =
        opts.signal?.aborted === true ? { kind: track.kind, status: "unavailable" } : await loadOne(track, opts);
      results[i] = result;
      opts.onSettled?.(result);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tracks.length) }, worker));
  return results;
}
