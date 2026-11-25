// The Stem_Bounce (the-program R21): one 48 kHz render per Bounce_Track, through the same code as
// the full bounce but without the master chain, each file attenuated by its own gain only.
// mixing-desk R8: mixed by default (Level, Pan, Room_Send of the Track's strips), or dry; Silent_Strips make
// no file in both modes; a file is stereo only when its own strips pan or send.
import { skipReasonText } from "../audio/deskText.js";
import { resolveMix } from "../audio/mixParams.js";
import type { MixParams } from "../audio/mixParams.js";
import { soundingStrips } from "../audio/mixTracks.js";
import { bounceTracksOf, leftOutPads } from "../audio/stemPartition.js";
import type { BounceTrack } from "../audio/stemPartition.js";
import { scheduleTransitions } from "../audio/transitions.js";
import { bounceLimit, deskPlanFor, planBounce, renderChannels, renderTrack, wavOf, wavOfChannels } from "./bounce.js";
import type { BounceDeps, BounceHooks, BounceInput, RenderOptions } from "./bounce.js";

export interface StemFile {
  track: BounceTrack;
  wav: Uint8Array;
  gainDb: number;
}

/** A Track with no file. `reason` is set only for a Silent_Strip (skipReasonText); a Track that plays nothing has none. */
export interface SkippedTrack extends BounceTrack {
  reason?: string;
}

export type StemBounceResult =
  | { ok: true; files: StemFile[]; skipped: SkippedTrack[]; leftOut: { bankId: string; hits: number }[]; seconds: number }
  | { ok: false; reason: "too-long" | "empty" | "cancelled" | "failed"; message: string };

export const ALL_SILENT_MESSAGE = "Every track is silent in the mix. Un-mute one, or take one off solo.";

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
  const { tracks: playing, skipped: idle } = bounceTracksOf(planned.schedule.events, effects, planned.laneKinds, [...input.stems.keys()], banks, parts, {
    guests: input.guests ?? [],
    ...(input.unavailableGuests === undefined ? {} : { unavailable: input.unavailableGuests }),
  });
  if (playing.length === 0) return { ok: false, reason: "empty", message: "There is nothing to bounce yet. Add sound to the song first." };

  // mixing-desk R8.4: the Mix is read once, here. A Track whose strips are all silent makes no file.
  const params: MixParams | null = input.desk === undefined ? null : resolveMix(input.desk.mix, input.desk.ids);
  const tracks: BounceTrack[] = [];
  const skipped: SkippedTrack[] = [...idle];
  for (const track of playing) {
    const why = params === null ? null : silentReasonOf(track, input, planned, params);
    if (why === null) tracks.push(track);
    else skipped.push({ ...track, reason: skipReasonText(why) });
  }
  if (tracks.length === 0) return { ok: false, reason: "empty", message: ALL_SILENT_MESSAGE };

  // R8.8, R8.9: each file's own Room tail counts toward the limit, and one refusal stops the whole archive.
  const plan = (track: BounceTrack) => deskPlanFor(input, planned.schedule, planned.plans, optionsOf(track));
  for (const track of tracks) {
    let tail: number;
    try {
      tail = plan(track)?.tailSeconds ?? 0;
    } catch (e) {
      return failed(track, e);
    }
    const over = bounceLimit(planned.schedule.totalSeconds + tail);
    if (!over.ok) return { ok: false, reason: "too-long", message: over.message ?? "This bounce is too long." };
  }

  const files: StemFile[] = [];
  hooks.onProgress(0);
  let last = 0;
  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i] as BounceTrack;
    if (hooks.signal?.aborted === true) return { ok: false, reason: "cancelled", message: "Bounce cancelled. Nothing was saved." };
    const fileHooks: BounceHooks = {
      onProgress: (p) => {
        const pct = Math.min(99, Math.floor(((i + p / 100) / tracks.length) * 100));
        if (pct > last) {
          last = pct;
          hooks.onProgress(pct);
        }
      },
      ...(hooks.signal === undefined ? {} : { signal: hooks.signal }),
    };
    const title = `${input.credits.title} (${track.name})`;
    let made: { wav: Uint8Array; gainDb: number } | null;
    try {
      if (plan(track)?.channels === 2) {
        const channels = await renderChannels(input, deps, fileHooks, planned, optionsOf(track));
        made = channels === null ? null : wavOfChannels(channels, input.credits, title);
      } else {
        const samples = await renderTrack(input, deps, fileHooks, planned, optionsOf(track));
        made = samples === null ? null : wavOf(samples, input.credits, title);
      }
    } catch (e) {
      return failed(track, e);
    }
    if (made === null) return { ok: false, reason: "cancelled", message: "Bounce cancelled. Nothing was saved." };
    files.push({ track, wav: made.wav, gainDb: made.gainDb });
  }
  hooks.onProgress(100);
  return { ok: true, files, skipped, leftOut: leftOutPads(planned.schedule.events, banks), seconds: planned.schedule.totalSeconds };
}

/** One Track, no master chain (R8.5). */
function optionsOf(track: BounceTrack): RenderOptions {
  return { only: track.id, chain: false };
}

function failed(track: BounceTrack, e: unknown): StemBounceResult {
  const why = e instanceof Error && e.message ? e.message : "the render stopped";
  return { ok: false, reason: "failed", message: `The ${track.name} track could not be rendered (${why}). Nothing was saved, and your project is unchanged.` };
}

/**
 * The reason a Track makes no file, or null. A Track is skipped when every strip it routes through is a
 * Silent_Strip (a bank whose own strip is silent but whose borrowed guest strip is not still plays). The
 * reason is that of the first silent strip. The Transitions_Track routes through no strip.
 */
function silentReasonOf(track: BounceTrack, input: BounceInput, planned: ReturnType<typeof planBounce>, params: MixParams) {
  const sounding = soundingStrips(planned.schedule.events, planned.laneKinds, input.banks ?? [], input.unavailableGuests ?? new Set<string>(), track.id);
  const mine = params.strips.filter((s) => sounding.has(s.id));
  if (mine.length === 0 || mine.length < sounding.size || mine.some((s) => s.silent === null)) return null;
  return mine[0]?.silent ?? null;
}
