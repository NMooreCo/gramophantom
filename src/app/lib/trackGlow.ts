// The glow token of each Program Track (the-program R12.3), as a token name, never a colour value. Pure.

export const ENGINE_GLOW_TOKEN: Readonly<Record<string, string>> = {
  sampler: "glow-voice",
  theremin: "glow-instrument-piano",
  "music-box": "glow-instrument-guitar",
  "parlour-organ": "glow-band",
  "ether-pad": "glow-fallback-0",
  "upright-bass": "glow-instrument-bass-saxophone",
};

/**
 * A spirit Lane: its glow. The original: glow-reference. The drums: amber. A bank: the glow of its
 * first filled pad's Lane (voice when empty). A part: its engine's accent (line when unknown).
 */
export function trackGlow(
  row: { kind: string; lane: string | null },
  laneGlow: (kind: string) => string,
  engine: string | null = null,
): string {
  if (row.kind === "drums") return "amber";
  if (row.kind === "original") return "glow-reference";
  if (row.kind === "part") return engine === null ? "line-strong" : (ENGINE_GLOW_TOKEN[engine] ?? "line-strong");
  if (row.lane === null) return "glow-voice";
  return laneGlow(row.lane);
}
