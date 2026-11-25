// mixing-desk R7.4, R7.6, R8.4, R8.5, R8.12, R10.8: the statements the Bounce dialog makes about
// what a run will write. Pure: text in, text out. No rights text lives here.
import type { OutputPlan } from "../../audio/mixParams.js";
import type { SkippedTrack } from "../../engine/stemBounce.js";

export const STEMS_MASTER_NOTE = "The master level and master chain are not applied to stems";

/** "Mono", or "Stereo, because the mix uses pan / a room / pan and a room". */
export function channelStatement(plan: OutputPlan): string {
  if (plan.channels === 1 || plan.cause === null) return "Mono";
  const cause = plan.cause === "pan" ? "pan" : plan.cause === "room" ? "a room" : "pan and a room";
  return `Stereo, because the mix uses ${cause}`;
}

/** "Room tail added: 1.8 seconds", or null when no tail is added. */
export function tailStatement(plan: OutputPlan): string | null {
  return plan.tailSeconds > 0 ? `Room tail added: ${plan.tailSeconds.toFixed(1)} seconds` : null;
}

export function stemsStatement(mode: "mixed" | "dry"): string {
  return `Stems: ${mode}`;
}

/** "Records in this bounce: A, B" for the guest records the Provenance_File will list; null when there are none. */
export function recordsStatement(titles: readonly string[]): string | null {
  return titles.length === 0 ? null : `Records in this bounce: ${titles.join(", ")}`;
}

/** One line for the Tracks with a Silent_Strip reason: "Skipped: Voice (muted), Drums (solo on another strip)." Null when none. */
export function skippedStatement(skipped: readonly SkippedTrack[]): string | null {
  const withReason = skipped.filter((t) => t.reason !== undefined);
  return withReason.length === 0 ? null : `Skipped: ${withReason.map((t) => `${t.name} (${t.reason})`).join(", ")}.`;
}
