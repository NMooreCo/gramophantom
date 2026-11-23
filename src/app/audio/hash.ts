// A small, stable string hash. Pure: used to pick a sleeve pattern and a fallback glow token,
// so the same text always gives the same choice.

/** FNV-1a, 32 bits, over the UTF-8 bytes of the text. Returns an unsigned integer. */
export function fnv1a32(text: string): number {
  let hash = 0x811c9dc5;
  const bytes = new TextEncoder().encode(typeof text === "string" ? text : "");
  for (const b of bytes) {
    hash ^= b;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}
