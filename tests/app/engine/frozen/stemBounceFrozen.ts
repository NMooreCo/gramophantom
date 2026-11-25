// mixing-desk task 1.1: FROZEN copy of src/app/engine/stemBounce.ts taken from HEAD before any edit (the Frozen_Reference).
// Only the import paths differ. Never imported by src/. Never edited: see frozen-manifest.json.
// The Stem_Bounce (the-program R21): one mono 48 kHz render per Bounce_Track, through the same code as
// the full bounce but without the master chain, each file attenuated by its own gain only.
import { bounceTracksOf, leftOutPads } from "../../../../src/app/audio/stemPartition.js";
import type { BounceTrack } from "../../../../src/app/audio/stemPartition.js";
import { scheduleTransitions } from "../../../../src/app/audio/transitions.js";
import { bounceLimit, planBounce, renderTrack, wavOf } from "./bounceFrozen.js";
import type { BounceDeps, BounceHooks, BounceInput } from "./bounceFrozen.js";

export interface StemFile {
  track: BounceTrack;
  wav: Uint8Array;
  gainDb: number;
}

export type StemBounceResult =
  | { ok: true; files: StemFile[]; skipped: BounceTrack[]; leftOut: { bankId: string; hits: number }[]; seconds: number }
  | { ok: false; reason: "too-long" | "empty" | "cancelled" | "failed"; message: string };

export async function stemBounce(input: BounceInput, deps: BounceDeps, hooks: BounceHooks): Promise<StemBounceResult> {
  if (input.target.kind !== "song" || input.song.length === 0) {
    return { ok: false, reason: "empty", message: "Add a section to the dance card first." };
  }
  const planned = planBounce(input);
  const limit = bounceLimit(planned.schedule.totalSeconds);
  if (!limit.ok) return { ok: false, reason: "too-long", message: limit.message ?? "This bounce is too long." };
  const effects = scheduleTransitions(input.song, input.tempo, { voiceLane: input.stems.has("voice") ? "voice" : null });
  const parts = input.scenes.reduce((n, s) => Math.max(n, s?.parts.length ?? 0), 0);
  const banks = input.banks ?? [];
  const { tracks, skipped } = bounceTracksOf(planned.schedule.events, effects, planned.laneKinds, [...input.stems.keys()], banks, parts, {
    guests: input.guests ?? [],
    ...(input.unavailableGuests === undefined ? {} : { unavailable: input.unavailableGuests }),
  });
  if (tracks.length === 0) return { ok: false, reason: "empty", message: "There is nothing to bounce yet. Add sound to the song first." };
  const files: StemFile[] = [];
  hooks.onProgress(0);
  let last = 0;
  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i] as BounceTrack;
    if (hooks.signal?.aborted === true) return { ok: false, reason: "cancelled", message: "Bounce cancelled. Nothing was saved." };
    let samples: Float32Array | null;
    try {
      samples = await renderTrack(
        input,
        deps,
        {
          onProgress: (p) => {
            const pct = Math.min(99, Math.floor(((i + p / 100) / tracks.length) * 100));
            if (pct > last) {
              last = pct;
              hooks.onProgress(pct);
            }
          },
          ...(hooks.signal === undefined ? {} : { signal: hooks.signal }),
        },
        planned,
        { only: track.id, chain: false },
      );
    } catch (e) {
      const why = e instanceof Error && e.message ? e.message : "the render stopped";
      return { ok: false, reason: "failed", message: `The ${track.name} track could not be rendered (${why}). Nothing was saved, and your project is unchanged.` };
    }
    if (samples === null) return { ok: false, reason: "cancelled", message: "Bounce cancelled. Nothing was saved." };
    const { wav, gainDb } = wavOf(samples, input.credits, `${input.credits.title} (${track.name})`);
    files.push({ track, wav, gainDb });
  }
  hooks.onProgress(100);
  return { ok: true, files, skipped, leftOut: leftOutPads(planned.schedule.events, banks), seconds: planned.schedule.totalSeconds };
}
