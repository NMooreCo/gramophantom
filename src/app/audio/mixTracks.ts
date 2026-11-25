// Which strip each Track and each sound belongs to on the Mixing_Desk (mixing-desk R1, R8, R10, R14).
// Pure: no I/O, no clock, no DOM, no Web Audio.
import type { ScheduledEvent } from "./bounceSchedule.js";
import type { MixTrackId } from "./deskModel.js";
import type { GuestEntry } from "./guestEntry.js";
import { guestHits } from "./guestProvenance.js";
import type { PadBank } from "./padBank.js";
import { resolvePadRef } from "./padStepRow.js";
import { trackOfEvent } from "./stemPartition.js";
import type { BounceTrackId } from "./stemPartition.js";
import { cellState } from "./trackPlan.js";
import type { ProgramContext, TrackRow } from "./trackPlan.js";
import type { Song } from "./songTimeline.js";

/**
 * The strips the Mix_Panel shows, in order: the Program's rows as given (spirits, the original, drums,
 * banks, parts), then one strip per Guest_Entry after them. There is none for the Transitions_Track,
 * and a repeated id is kept once. A greyed Lane still has an entry (the panel hatches it).
 */
export function deskStripsOf(rows: readonly Pick<TrackRow, "id">[], guests: readonly Pick<GuestEntry, "id">[]): MixTrackId[] {
  const out: MixTrackId[] = [];
  const seen = new Set<MixTrackId>();
  const add = (id: MixTrackId): void => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push(id);
  };
  for (const r of rows) add(r.id);
  for (const g of guests) add(`guest:${g.id}`);
  return out;
}

/**
 * The strip one scheduled event goes through. Drums go to `drums`, synth notes to `part:<i>`. A pad hit
 * goes to `guest:<record>` when its Pad borrows a record, else to `bank:<bank id>`. A Pad that does not
 * resolve gives null (silent, as today).
 */
export function stripOfEvent(e: ScheduledEvent, banks: readonly PadBank[]): MixTrackId | null {
  if (e.kind === "drum") return "drums";
  if (e.kind === "synth") return `part:${e.partIndex}`;
  const pad = resolvePadRef(banks, { bank: e.bankId, pad: e.padIndex });
  if (pad === null) return null;
  return pad.slice.record === undefined ? `bank:${e.bankId}` : `guest:${pad.slice.record}`;
}

/**
 * The strips with at least one source in the render: the Lanes in `laneKinds`, then each event's strip.
 * Pad hits whose slice is the original (left out), unresolved Pads and hits of an Unavailable_Guest add
 * nothing. `only` limits the result to the strips the events and Lanes of that one Bounce_Track feed
 * (a bank file includes the guest strips its Pads borrow from); "transitions" feeds no strip.
 */
export function soundingStrips(
  events: readonly ScheduledEvent[],
  laneKinds: readonly string[],
  banks: readonly PadBank[],
  unavailable: ReadonlySet<string>,
  only?: BounceTrackId,
): Set<MixTrackId> {
  const out = new Set<MixTrackId>();
  for (const k of laneKinds) {
    const id: MixTrackId = k === "original" ? "original" : `lane:${k}`;
    if (only === undefined || only === id) out.add(id);
  }
  for (const e of events) {
    if (only !== undefined && trackOfEvent(e) !== only) continue;
    if (e.kind === "pad") {
      const pad = resolvePadRef(banks, { bank: e.bankId, pad: e.padIndex });
      if (pad === null || pad.slice.lane === "original") continue;
      if (pad.slice.record !== undefined && unavailable.has(pad.slice.record)) continue;
    }
    const id = stripOfEvent(e, banks);
    if (id !== null) out.add(id);
  }
  return out;
}

/**
 * True when the strip has nothing to mix in the Song, for the panel's "plays nothing in this song".
 * A host Track uses the Program's own `cellState` (never "on" in any Section); a bank also needs one
 * pad hit of its own (a bank that only plays borrowed records plays nothing); a guest needs a hit.
 * `unavailable` (optional) makes the hits of an Unavailable_Guest count for nothing.
 */
export function stripNeverPlays(
  song: Song,
  ctx: ProgramContext,
  events: readonly ScheduledEvent[],
  id: MixTrackId,
  unavailable?: ReadonlySet<string>,
): boolean {
  if (id.startsWith("guest:")) {
    const rec = id.slice("guest:".length);
    if (unavailable?.has(rec) === true) return true;
    return (guestHits(events, ctx.banks).get(rec) ?? 0) === 0;
  }
  const track = id as Exclude<MixTrackId, `guest:${string}`>;
  if (!song.some((section) => cellState(ctx, section, track) === "on")) return true;
  if (track.startsWith("bank:")) {
    return !events.some((e) => e.kind === "pad" && stripOfEvent(e, ctx.banks) === track && !isOriginalPad(e, ctx.banks));
  }
  return false;
}

function isOriginalPad(e: ScheduledEvent, banks: readonly PadBank[]): boolean {
  if (e.kind !== "pad") return false;
  return resolvePadRef(banks, { bank: e.bankId, pad: e.padIndex })?.slice.lane === "original";
}
