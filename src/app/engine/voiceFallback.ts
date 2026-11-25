// The try-stretch-else-buffer step shared by the live table (tableCore.ts) and the offline
// bounce (bounce.ts). Typed against BaseAudioContext so an OfflineAudioContext fits.

import type { Voice } from "./stretcher.js";

export interface VoiceFallbackDeps<C extends BaseAudioContext = BaseAudioContext> {
  createBufferVoice(ctx: C, buffer: AudioBuffer): Voice;
  /** Rejects (any error) when the stretch cannot start. */
  createStretchVoice(ctx: C, channels: Float32Array[], rate: number): Promise<Voice>;
}

export interface StretchOrBufferResult {
  voice: Voice;
  kind: "stretch" | "buffer";
  /** The stretch was tried and failed, so the voice is a plain BufferVoice. */
  stretchFailed: boolean;
}

function channelsOf(buffer: AudioBuffer): Float32Array[] {
  const out: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) out.push(buffer.getChannelData(c));
  return out;
}

/** Builds a stretch voice at `rate`; on any error builds a buffer voice and reports the failure. */
export async function stretchOrBuffer<C extends BaseAudioContext>(
  deps: VoiceFallbackDeps<C>,
  ctx: C,
  buffer: AudioBuffer,
  rate: number,
): Promise<StretchOrBufferResult> {
  try {
    // The worklet gets its own copy of the samples: addBuffers may transfer them.
    const voice = await deps.createStretchVoice(ctx, channelsOf(buffer).map((ch) => ch.slice()), rate);
    return { voice, kind: "stretch", stretchFailed: false };
  } catch {
    return { voice: deps.createBufferVoice(ctx, buffer), kind: "buffer", stretchFailed: true };
  }
}
