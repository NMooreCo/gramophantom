/**
 * Synthetic room impulse responses for the three Rooms. Pure: seeded PRNG, no
 * clock, no Math.random, no AudioContext, no I/O. The same call returns the
 * same samples. Caching lives in the engine.
 */

import { mulberry32 } from "./prng.js";

export type RoomName = "parlour" | "dance-hall" | "picture-palace";

export const ROOM_SAMPLE_RATES = [44100, 48000] as const;

export interface RoomSpec {
  lengthS: number;
  rt60S: number;
  preDelayMs: number;
  taps: number;
  tapWindowMs: number;
  seedLeft: number;
  seedRight: number;
}

export const ROOM_SPECS: Readonly<Record<RoomName, RoomSpec>> = {
  parlour: {
    lengthS: 0.9,
    rt60S: 0.6,
    preDelayMs: 4,
    taps: 6,
    tapWindowMs: 30,
    seedLeft: 0x1a2b3c01,
    seedRight: 0x1a2b3c02,
  },
  "dance-hall": {
    lengthS: 1.5,
    rt60S: 1.0,
    preDelayMs: 12,
    taps: 8,
    tapWindowMs: 60,
    seedLeft: 0x1a2b3c11,
    seedRight: 0x1a2b3c12,
  },
  "picture-palace": {
    lengthS: 3.6,
    rt60S: 2.4,
    preDelayMs: 24,
    taps: 10,
    tapWindowMs: 90,
    seedLeft: 0x1a2b3c21,
    seedRight: 0x1a2b3c22,
  },
};

/** Σ(left²) + Σ(right²) of every impulse: one unit of energy per channel. */
export const ROOM_TOTAL_ENERGY = 2;

/** ln(10^3): amplitude falls to 10^-3 (energy down 60 dB) after rt60S. */
const DECAY_K = 6.907755;
const RAMP_S = 0.01;
const FADE_S = 0.01;
const FC_START = 6000;
const FC_END = 1500;

function isRoom(room: unknown): room is RoomName {
  return typeof room === "string" && Object.prototype.hasOwnProperty.call(ROOM_SPECS, room);
}

function channel(spec: RoomSpec, seed: number, n: number, sampleRate: number): Float64Array {
  const rand = mulberry32(seed);
  const x = new Float64Array(n);
  const preSamples = Math.round((spec.preDelayMs / 1000) * sampleRate);
  const envelope = (t: number): number => Math.exp((-DECAY_K * t) / spec.rt60S);

  // 1 and 2: triangular noise tail under the envelope, through the damping low-pass.
  let y = 0;
  const ratio = FC_END / FC_START;
  for (let i = preSamples; i < n; i++) {
    const t = (i - preSamples) / sampleRate;
    const u1 = rand();
    const u2 = rand();
    const ramp = Math.min(1, t / RAMP_S);
    const raw = (u1 + u2 - 1) * envelope(t) * ramp;
    const fc = FC_START * Math.pow(ratio, t / spec.rt60S);
    const a = Math.exp((-2 * Math.PI * fc) / sampleRate);
    y = (1 - a) * raw + a * y;
    x[i] = y;
  }

  // 3: early taps.
  const windowSamples = (spec.tapWindowMs / 1000) * sampleRate;
  for (let k = 0; k < spec.taps; k++) {
    const pos = preSamples + Math.floor(rand() * windowSamples);
    const sign = rand() < 0.5 ? -1 : 1;
    const t = (pos - preSamples) / sampleRate;
    if (pos < n) x[pos] = (x[pos] ?? 0) + sign * 0.7 * envelope(t);
  }

  // 4: 10 ms linear fade-out.
  const fade = Math.min(n, Math.max(1, Math.round(FADE_S * sampleRate)));
  for (let j = 0; j < fade; j++) {
    const i = n - fade + j;
    x[i] = (x[i] ?? 0) * ((fade - 1 - j) / fade);
  }
  return x;
}

export function roomImpulse(
  room: RoomName,
  sampleRate: number,
): { left: Float32Array; right: Float32Array } {
  if (!isRoom(room)) {
    throw new RangeError(
      `roomImpulse: room must be parlour, dance-hall or picture-palace, got ${String(room)}`,
    );
  }
  if (!(ROOM_SAMPLE_RATES as readonly number[]).includes(sampleRate)) {
    throw new RangeError(`roomImpulse: sampleRate must be 44100 or 48000, got ${String(sampleRate)}`);
  }
  const spec = ROOM_SPECS[room];
  const n = Math.round(spec.lengthS * sampleRate);
  const l = channel(spec, spec.seedLeft, n, sampleRate);
  const r = channel(spec, spec.seedRight, n, sampleRate);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const a = l[i] ?? 0;
    const b = r[i] ?? 0;
    energy += a * a + b * b;
  }
  const scale = energy > 0 ? Math.sqrt(ROOM_TOTAL_ENERGY / energy) : 0;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    left[i] = (l[i] ?? 0) * scale;
    right[i] = (r[i] ?? 0) * scale;
  }
  return { left, right };
}

export function roomTailSeconds(room: RoomName): number {
  if (!isRoom(room)) {
    throw new RangeError(
      `roomTailSeconds: room must be parlour, dance-hall or picture-palace, got ${String(room)}`,
    );
  }
  return ROOM_SPECS[room].lengthS;
}
