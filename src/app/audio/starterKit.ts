// The Starter's Light_Kit and Mix (better-songs R5). Pure: no I/O, no clock, no random value.
// Kick only on steps 0 and 8 (the Chorus may add 10), snare on 4 and 12, closed hats on even steps.
// No open hat and no clap. Intro and Break are empty.
import { DEFAULT_MIX, withStrip } from "./deskModel.js";
import type { DeskMix } from "./deskModel.js";
import { DRUM_VOICES, STEPS } from "./grid.js";
import type { Pattern } from "./grid.js";
import type { Role } from "./starterForm.js";

/** The highest level (dB) the Starter sets on the Mix's drums strip. Within the strip scale -60..6. */
export const STARTER_DRUMS_LEVEL = -9;

interface KitVariant {
  verse: { kick: readonly number[]; snare: readonly number[]; hat: readonly number[] };
  chorus: { kick: readonly number[]; snare: readonly number[]; hat: readonly number[] };
}

const EVEN: readonly number[] = [0, 2, 4, 6, 8, 10, 12, 14];
const QUARTERS: readonly number[] = [0, 4, 8, 12];
const OFFBEATS: readonly number[] = [2, 6, 10, 14];

/** Variant 0 is the Take 1 kit. */
export const LIGHT_KIT_VARIANTS: readonly KitVariant[] = [
  {
    verse: { kick: [0, 8], snare: [4, 12], hat: QUARTERS },
    chorus: { kick: [0, 8], snare: [4, 12], hat: EVEN },
  },
  {
    verse: { kick: [0], snare: [4, 12], hat: EVEN },
    chorus: { kick: [0, 8, 10], snare: [4, 12], hat: EVEN },
  },
  {
    verse: { kick: [0, 8], snare: [12], hat: OFFBEATS },
    chorus: { kick: [0, 8], snare: [4, 12], hat: QUARTERS },
  },
  {
    verse: { kick: [0, 8], snare: [4], hat: EVEN },
    chorus: { kick: [0, 8, 10], snare: [4, 12], hat: OFFBEATS },
  },
  {
    verse: { kick: [8], snare: [4, 12], hat: QUARTERS },
    chorus: { kick: [0, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12] },
  },
  {
    verse: { kick: [0, 8], snare: [4, 12], hat: [2, 6, 10, 14] },
    chorus: { kick: [0, 8, 10], snare: [4, 12], hat: [0, 4, 8, 12] },
  },
];

/** The Light_Kit variant for a Take: 0 for Take 1, otherwise by the Take_Seed and never 0. */
export function lightKitVariant(take: number, seed: number): number {
  if (!Number.isInteger(take) || take <= 1) return 0;
  const others = LIGHT_KIT_VARIANTS.length - 1;
  return 1 + (Math.abs(Math.trunc(seed)) % others);
}

function patternOf(kick: readonly number[], snare: readonly number[], hat: readonly number[]): Pattern {
  return DRUM_VOICES.map((voice) => {
    const on = voice === "kick" ? kick : voice === "snare" ? snare : voice === "closed-hat" ? hat : [];
    return Array.from({ length: STEPS }, (_, s) => on.includes(s));
  });
}

/** The drum pattern for a Role and variant. Intro and Break are empty. A bad variant wraps into range. */
export function lightKitPattern(role: Role, variant: number): Pattern {
  if (role === "intro" || role === "break") return patternOf([], [], []);
  const n = LIGHT_KIT_VARIANTS.length;
  const i = Number.isInteger(variant) ? ((variant % n) + n) % n : 0;
  const v = (LIGHT_KIT_VARIANTS[i] as KitVariant)[role];
  return patternOf(v.kick, v.snare, v.hat);
}

/** The Starter's Mix: one drums strip at STARTER_DRUMS_LEVEL. */
export function starterMix(): DeskMix {
  return withStrip(DEFAULT_MIX, "drums", { level: STARTER_DRUMS_LEVEL });
}
