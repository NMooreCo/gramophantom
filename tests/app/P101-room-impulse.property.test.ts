import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  ROOM_SPECS,
  ROOM_SAMPLE_RATES,
  ROOM_TOTAL_ENERGY,
  roomImpulse,
  type RoomName,
} from "../../src/app/audio/roomImpulse";

/**
 * Feature: mixing-desk, Property 101: Room_Impulse is deterministic, finite,
 * ordered and energy-matched.
 * **Validates: Requirements 4.1, 4.2, 4.4, 4.5, 4.6, 5.13**
 */

const ROOMS: RoomName[] = ["parlour", "dance-hall", "picture-palace"];

const cache = new Map<string, { left: Float32Array; right: Float32Array }>();
function cached(room: RoomName, rate: number) {
  const key = `${room}@${rate}`;
  let v = cache.get(key);
  if (!v) {
    v = roomImpulse(room, rate);
    cache.set(key, v);
  }
  return v;
}

function energy(ir: { left: Float32Array; right: Float32Array }): number {
  let e = 0;
  for (let i = 0; i < ir.left.length; i++) {
    const a = ir.left[i]!;
    const b = ir.right[i]!;
    e += a * a + b * b;
  }
  return e;
}

/** Schroeder backward integration of both channels; T30 (-5 to -35 dB) times two. */
function measuredRt60(ir: { left: Float32Array; right: Float32Array }, rate: number): number {
  const n = ir.left.length;
  const edc = new Float64Array(n);
  let acc = 0;
  for (let i = n - 1; i >= 0; i--) {
    acc += ir.left[i]! ** 2 + ir.right[i]! ** 2;
    edc[i] = acc;
  }
  const total = edc[0]!;
  const db = (i: number) => 10 * Math.log10(edc[i]! / total);
  let t5 = -1;
  let t35 = -1;
  for (let i = 0; i < n; i++) {
    const d = db(i);
    if (t5 < 0 && d <= -5) t5 = i;
    if (d <= -35) {
      t35 = i;
      break;
    }
  }
  return ((t35 - t5) / rate) * 2;
}

const roomRate = fc.record({
  room: fc.constantFrom(...ROOMS),
  rate: fc.constantFrom(...ROOM_SAMPLE_RATES),
});

describe("P101 Room_Impulse", () => {
  it("is deterministic, finite, energy-matched, stereo-different and decays", () => {
    fc.assert(
      fc.property(roomRate, ({ room, rate }) => {
        const a = cached(room, rate);
        const b = roomImpulse(room, rate);
        const n = Math.round(ROOM_SPECS[room].lengthS * rate);
        expect(a.left.length).toBe(n);
        expect(a.right.length).toBe(n);
        expect(Buffer.from(b.left.buffer).equals(Buffer.from(a.left.buffer))).toBe(true);
        expect(Buffer.from(b.right.buffer).equals(Buffer.from(a.right.buffer))).toBe(true);
        for (let i = 0; i < n; i++) {
          if (!Number.isFinite(a.left[i]!) || !Number.isFinite(a.right[i]!)) return false;
        }
        expect(Math.abs(energy(a) - ROOM_TOTAL_ENERGY) / ROOM_TOTAL_ENERGY).toBeLessThan(1e-6);
        expect(Buffer.from(a.left.buffer).equals(Buffer.from(a.right.buffer))).toBe(false);
        return true;
      }),
      { numRuns: 100 },
    );
  });

  it("gives the three Rooms equal total energy at the same rate, within 1e-6 relative", () => {
    fc.assert(
      fc.property(fc.constantFrom(...ROOM_SAMPLE_RATES), (rate) => {
        const [p, d, h] = ROOMS.map((r) => energy(cached(r, rate))) as [number, number, number];
        for (const [x, y] of [
          [p, d],
          [d, h],
          [p, h],
        ] as const) {
          expect(Math.abs(x - y) / Math.max(x, y)).toBeLessThan(1e-6);
        }
        return true;
      }),
      { numRuns: 100 },
    );
  });

  it("orders decay times strictly: nominal and measured, at every rate", () => {
    expect(ROOM_SPECS.parlour.rt60S).toBeLessThan(ROOM_SPECS["dance-hall"].rt60S);
    expect(ROOM_SPECS["dance-hall"].rt60S).toBeLessThan(ROOM_SPECS["picture-palace"].rt60S);
    fc.assert(
      fc.property(fc.constantFrom(...ROOM_SAMPLE_RATES), (rate) => {
        const [p, d, h] = ROOMS.map((r) => measuredRt60(cached(r, rate), rate)) as [
          number,
          number,
          number,
        ];
        return p < d && d < h;
      }),
      { numRuns: 100 },
    );
  });
});
