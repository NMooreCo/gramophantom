/**
 * Seeded PRNG helpers. Pure: no clock, no Math.random, no I/O.
 * Every function that needs chance takes a Seed and builds its generator here.
 */

/** mulberry32: a small seeded PRNG. Same algorithm as synthVoices.ts. Values lie in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * FNV-1a (32 bit) over the parts. Each part is written as its type letter
 * ("s" string, "n" number), then its text, then a NUL character ("\u0000"),
 * so ("a", "b") and ("ab") differ, and so do "1" and 1. Returns a whole number
 * from 0 to 4294967295. The text is hashed as UTF-16 code units.
 */
export function hashSeed(...parts: (string | number)[]): number {
  const text = parts
    .map((p) => (typeof p === "number" ? `n${String(p)}` : `s${p}`) + "\u0000")
    .join("");
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
