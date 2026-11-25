// One Room_Impulse per room and sample rate, generated once per page (mixing-desk R4.7).
// The impulse is pure data from audio/roomImpulse.ts; this module only remembers it.
import { roomImpulse } from "../audio/roomImpulse.js";
import type { RoomName } from "../audio/roomImpulse.js";

export interface RoomBuffers {
  left: Float32Array;
  right: Float32Array;
}

const cache = new Map<string, RoomBuffers>();

/** The impulse of a Room at a sample rate (44100 or 48000), generated on first use and shared after. Throws RangeError as `roomImpulse` does. */
export function roomBuffers(room: RoomName, sampleRate: number): RoomBuffers {
  const key = `${room}@${sampleRate}`;
  let found = cache.get(key);
  if (found === undefined) {
    found = roomImpulse(room, sampleRate);
    cache.set(key, found);
  }
  return found;
}

/** Test hook: the number of impulses held. */
export function roomCacheSize(): number {
  return cache.size;
}
