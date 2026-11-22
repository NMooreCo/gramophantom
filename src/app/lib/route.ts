// The app's places, kept in the URL hash so a record can be opened directly and the
// browser's Back button works. No router library.
export type Route = { screen: "floor" } | { screen: "record"; id: string } | { screen: "seance"; id: string };

// The same shape the Worker accepts for a side id.
const ID = /^[a-z0-9][a-z0-9-]{0,99}$/;
const RECORD = /^#\/record\/([^/?#]*)(\/seance)?$/;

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
  if (!ID.test(id)) return { screen: "floor" };
  return m[2] === undefined ? { screen: "record", id } : { screen: "seance", id };
}

/** The hash that opens a record's turntable. */
export function recordHash(id: string): string {
  return `#/record/${encodeURIComponent(id)}`;
}

/** The hash that opens a record's séance table. */
export function seanceHash(id: string): string {
  return `${recordHash(id)}/seance`;
}

export const FLOOR_HASH = "#/";
