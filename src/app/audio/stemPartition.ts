// Which Track each scheduled event belongs to, and which Tracks a stem bounce renders (the-program R21).
// Pure: no I/O, no clock, no Web Audio.
import type { ScheduledEvent } from "./bounceSchedule.js";
import type { PadBank } from "./padBank.js";
import { bankLetter } from "./padBank.js";
import { resolvePadRef } from "./padStepRow.js";
import type { TransitionEffect } from "./transitions.js";
import type { TrackId } from "./trackPlan.js";

export type BounceTrackId = TrackId | "transitions";

/** Every event has exactly one owner (R21.15). */
export function trackOfEvent(e: ScheduledEvent): BounceTrackId {
  if (e.kind === "drum") return "drums";
  if (e.kind === "pad") return `bank:${e.bankId}`;
  return `part:${e.partIndex}`;
}

export function partitionEvents(events: readonly ScheduledEvent[]): Map<BounceTrackId, ScheduledEvent[]> {
  const out = new Map<BounceTrackId, ScheduledEvent[]>();
  for (const e of events) {
    const t = trackOfEvent(e);
    const list = out.get(t);
    if (list === undefined) out.set(t, [e]);
    else list.push(e);
  }
  return out;
}

/** Pad hits whose source is the Reference_Lane: silent in every bounce, counted by bank (R21.4). */
export function leftOutPads(events: readonly ScheduledEvent[], banks: readonly PadBank[]): { bankId: string; hits: number }[] {
  const counts = new Map<string, number>();
  for (const e of events) {
    if (e.kind !== "pad") continue;
    const pad = resolvePadRef(banks, { bank: e.bankId, pad: e.padIndex });
    if (pad !== null && pad.slice.lane === "original") counts.set(e.bankId, (counts.get(e.bankId) ?? 0) + 1);
  }
  return banks.filter((b) => counts.has(b.id)).map((b) => ({ bankId: b.id, hits: counts.get(b.id) as number }));
}

export interface BounceTrack {
  id: BounceTrackId;
  /** The file kind, for example "song-voice", "song-bank-a", "song-part-1". */
  kind: string;
  /** The Track's name for the dialog and the INFO title. */
  name: string;
}

/**
 * The Tracks a stem bounce renders, in Program order, and the ones it skips as silent (R21.5, R21.6).
 * `laneKinds` are the WAV stems that sound somewhere in the Song (never "original").
 */
export function bounceTracksOf(
  events: readonly ScheduledEvent[],
  effects: readonly TransitionEffect[],
  laneKinds: readonly string[],
  allLanes: readonly string[],
  banks: readonly PadBank[],
  parts: number,
): { tracks: BounceTrack[]; skipped: BounceTrack[] } {
  const all: BounceTrack[] = [];
  for (const k of allLanes) {
    if (k === "original") continue;
    const short = k.startsWith("instrument-") ? k.slice("instrument-".length) : k;
    all.push({ id: `lane:${k}`, kind: `song-${k}`, name: short });
  }
  all.push({ id: "drums", kind: "song-drums", name: "drums" });
  banks.forEach((b, i) => all.push({ id: `bank:${b.id}`, kind: `song-bank-${bankLetter(i).toLowerCase()}`, name: b.name }));
  for (let i = 0; i < parts; i++) all.push({ id: `part:${i}`, kind: `song-part-${i + 1}`, name: `part ${i + 1}` });
  all.push({ id: "transitions", kind: "song-transitions", name: "transitions" });
  const owned = partitionEvents(
    events.filter((e) => {
      if (e.kind !== "pad") return true;
      const pad = resolvePadRef(banks, { bank: e.bankId, pad: e.padIndex });
      return pad !== null && pad.slice.lane !== "original";
    }),
  );
  const sounds = (t: BounceTrack): boolean => {
    if (t.id === "transitions") return effects.some((e) => e.kind === "riser");
    if (t.id.startsWith("lane:")) return laneKinds.includes(t.id.slice(5));
    return (owned.get(t.id)?.length ?? 0) > 0;
  };
  return { tracks: all.filter(sounds), skipped: all.filter((t) => !sounds(t) && t.id !== "transitions") };
}
