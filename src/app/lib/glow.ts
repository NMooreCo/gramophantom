import { fnv1a32 } from "../audio/hash.js";

// The glow colour of a stem kind, as the name of a token in tokens.css (never a colour value).

export const FIXED_INSTRUMENTS: readonly string[] = [
  "piano",
  "cornet",
  "tuba",
  "guitar",
  "banjo",
  "clarinet",
  "violin",
  "bass-saxophone",
];
export const FALLBACK_COUNT = 8;

const FALLBACK_ZERO = "glow-fallback-0";
const INSTRUMENT_PREFIX = "instrument-";

function fallback(name: string): string {
  if (name === "") return FALLBACK_ZERO;
  return `glow-fallback-${fnv1a32(name) % FALLBACK_COUNT}`;
}

/** "voice", "band", "original" or "reference", or "instrument-<name>". Never throws. */
export function glowToken(kind: string): string {
  if (typeof kind !== "string" || kind === "") return FALLBACK_ZERO;
  if (kind === "voice") return "glow-voice";
  if (kind === "band") return "glow-band";
  if (kind === "reference" || kind === "original") return "glow-reference";
  if (kind.startsWith(INSTRUMENT_PREFIX)) {
    const name = kind.slice(INSTRUMENT_PREFIX.length);
    if (FIXED_INSTRUMENTS.includes(name)) return `glow-instrument-${name}`;
    return fallback(name);
  }
  return fallback(kind);
}
