// The app's two places, kept in the URL hash so a record can be opened directly and the
// browser's Back button works. No router library.

export type Route = { screen: "floor" } | { screen: "record"; id: string };

// The same shape the Worker accepts for a side id.
const ID = /^[a-z0-9][a-z0-9-]{0,99}$/;
const RECORD = /^#\/record\/([^/?#]*)$/;

/** Reads a location hash. Anything that is not a well-formed record link is the shop floor. */
export function parseHash(hash: string): Route {
  const m = RECORD.exec(hash);
  if (m === null) return { screen: "floor" };
  let id: string;
  try {
    id = decodeURIComponent(m[1] ?? "");
  } catch {
    return { screen: "floor" };
  }
  return ID.test(id) ? { screen: "record", id } : { screen: "floor" };
}

/** The hash that opens a record's turntable. */
export function recordHash(id: string): string {
  return `#/record/${encodeURIComponent(id)}`;
}

export const FLOOR_HASH = "#/";
