import { fnv1a32 } from "../audio/hash.js";

// Which drawn sleeve a record gets: a pattern from its id and a colour token from its crate.

export interface SleeveSpec {
  pattern: number;
  crateToken: string;
}
export const SLEEVE_PATTERNS = 8;
export const CRATE_KEYS: readonly string[] = [
  "blues",
  "hot-jazz",
  "dance-band",
  "old-time",
  "stage-and-parlor",
];

export function sleeveSpec(id: string, crate: string | undefined): SleeveSpec {
  const pattern = typeof id === "string" && id !== "" ? fnv1a32(id) % SLEEVE_PATTERNS : 0;
  const known = typeof crate === "string" && CRATE_KEYS.includes(crate);
  return { pattern, crateToken: known ? `crate-${crate}` : "crate-default" };
}
