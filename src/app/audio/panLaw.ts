/**
 * The Pan_Law for the mixing desk. Pure: no AudioContext, no DOM, no I/O.
 *
 * Equal-power, with unity gain on both sides at the centre so a centred track
 * plays as it does today. The live graph and the offline render both use this
 * function; no node's built-in pan law is used.
 */

const SQRT2 = Math.SQRT2;

/** Equal-power. pan is clamped to [-100, 100]; NaN is 0. */
export function panGains(pan: number): { left: number; right: number } {
  const p = Number.isNaN(pan) ? 0 : Math.min(100, Math.max(-100, pan));
  if (p === 0) return { left: 1, right: 1 };
  if (p === -100) return { left: SQRT2, right: 0 };
  if (p === 100) return { left: 0, right: SQRT2 };
  const theta = ((p + 100) / 200) * (Math.PI / 2);
  return { left: SQRT2 * Math.cos(theta), right: SQRT2 * Math.sin(theta) };
}
