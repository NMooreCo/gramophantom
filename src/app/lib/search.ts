// Pure search helpers for the shop floor. No DOM, no clock, no network.

/** The Catalog API refuses a longer query; the search box's maxLength uses this. */
export const MAX_QUERY_UNITS = 100;

/**
 * Trim the raw search text. Returns null when nothing is left, so the caller
 * sends no request and shows the crates instead.
 */
export function normalizeQuery(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed.length === 0 ? null : trimmed;
}
