/**
 * Mix_Params: the one function the live graph and the offline render both read.
 * Pure: no AudioContext, no DOM, no I/O.
 */

import { stripOf } from "./deskModel.js";
import type { DeskMix, MixTrackId, RoomChoice } from "./deskModel.js";
import { levelToGain } from "./level.js";
import { panGains } from "./panLaw.js";
import { roomTailSeconds } from "./roomImpulse.js";

export type SilentReason = "muted" | "level-off" | "solo-elsewhere";

export interface StripParams {
  id: MixTrackId;
  silent: SilentReason | null;
  /** Linear Level gain. 0 when silent. */
  gain: number;
  /** panGains(pan). (1, 1) at Pan 0. */
  panLeft: number;
  panRight: number;
  /** Effective linear send, 0 to 1. 0 when silent, when the Room is off, or when Room_Send is 0. */
  send: number;
  /** silent === null, gain === 1, panLeft === 1, panRight === 1, send === 0. */
  neutral: boolean;
}

export interface MixParams {
  /** One entry per requested id, in the order given. A missing strip resolves as DEFAULT_STRIP. */
  strips: readonly StripParams[];
  /** levelToGain(master). */
  master: number;
  room: RoomChoice;
  anySolo: boolean;
}

export interface StripNodes {
  /** Level gain node value, or null when no level node is needed (gain is 1). */
  level: number | null;
  /** [left, right] pan gains, or null when Pan is 0. */
  pan: readonly [number, number] | null;
  /** Send gain node value, or null when send is 0. */
  send: number | null;
}

export interface OutputPlan {
  channels: 1 | 2;
  /** Why it is stereo. null for mono. */
  cause: null | "pan" | "room" | "pan-and-room";
  /** Seconds added after the Song. 0 unless an audible send above 0 meets a Room that is not off. */
  tailSeconds: number;
}

export function resolveMix(mix: DeskMix, ids: readonly MixTrackId[]): MixParams {
  const strips = ids.map((id) => ({ id, strip: stripOf(mix, id) }));
  const anySolo = strips.some((s) => s.strip.solo);
  const roomOn = mix.room !== "off";
  const out: StripParams[] = strips.map(({ id, strip }) => {
    const level = levelToGain(strip.level);
    const silent: SilentReason | null = strip.mute
      ? "muted"
      : level === 0
        ? "level-off"
        : anySolo && !strip.solo
          ? "solo-elsewhere"
          : null;
    const gain = silent === null ? level : 0;
    const { left, right } = panGains(strip.pan);
    const send = silent === null && roomOn ? strip.send / 100 : 0;
    const neutral = silent === null && gain === 1 && left === 1 && right === 1 && send === 0;
    return { id, silent, gain, panLeft: left, panRight: right, send, neutral };
  });
  return { strips: out, master: levelToGain(mix.master), room: mix.room, anySolo };
}

export function stripNodePlan(p: StripParams): StripNodes {
  return {
    level: p.gain === 1 ? null : p.gain,
    pan: p.panLeft === 1 && p.panRight === 1 ? null : [p.panLeft, p.panRight],
    send: p.send === 0 ? null : p.send,
  };
}

function soundingStrips(params: MixParams, sounding: ReadonlySet<MixTrackId>): StripParams[] {
  return params.strips.filter((s) => sounding.has(s.id));
}

export function outputPlan(params: MixParams, sounding: ReadonlySet<MixTrackId>): OutputPlan {
  const audible = soundingStrips(params, sounding).filter((s) => s.silent === null);
  const pan = audible.some((s) => s.panLeft !== 1 || s.panRight !== 1);
  const room = params.room !== "off" && audible.some((s) => s.send > 0);
  const cause = pan && room ? "pan-and-room" : pan ? "pan" : room ? "room" : null;
  return {
    channels: cause === null ? 1 : 2,
    cause,
    tailSeconds: room && params.room !== "off" ? roomTailSeconds(params.room) : 0,
  };
}

export function needsDesk(params: MixParams, sounding: ReadonlySet<MixTrackId>): boolean {
  return params.master !== 1 || soundingStrips(params, sounding).some((s) => !s.neutral);
}
