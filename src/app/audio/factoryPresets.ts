// The first Factory_Presets (Requirements 5.3, 15.8). Pure data: no I/O, no DOM.
// Every entry is a valid Patch under validatePatch. Sampler source 0 = the whole phrase.

import type { Patch } from "./patchSchema.js";

export interface FactoryPreset {
  readonly id: string;
  readonly patch: Patch;
}

export const FACTORY_PRESETS: readonly FactoryPreset[] = [
  {
    id: "sampler-candle-stub",
    patch: {
      name: "Candle Stub",
      engine: "sampler",
      schemaVersion: 1,
      params: {
        source: 0,
        attackMs: 20,
        decayMs: 300,
        sustainPct: 70,
        releaseMs: 600,
        cutoffHz: 6000,
        resonanceDb: 2,
        startSec: 0,
        endSec: 2,
        loop: 0,
        glideMs: 0,
        warblePct: 15,
        tuneToRecord: 1,
      },
    },
  },
  {
    id: "sampler-dust-on-the-needle",
    patch: {
      name: "Dust on the Needle",
      engine: "sampler",
      schemaVersion: 1,
      params: {
        source: 0,
        attackMs: 3,
        decayMs: 120,
        sustainPct: 0,
        releaseMs: 150,
        cutoffHz: 3500,
        resonanceDb: 4,
        startSec: 0,
        endSec: 0.5,
        loop: 0,
        glideMs: 0,
        warblePct: 40,
        tuneToRecord: 1,
      },
    },
  },
  {
    id: "sampler-parlour-draught",
    patch: {
      name: "Parlour Draught",
      engine: "sampler",
      schemaVersion: 1,
      params: {
        source: 0,
        attackMs: 400,
        decayMs: 500,
        sustainPct: 85,
        releaseMs: 1500,
        cutoffHz: 2500,
        resonanceDb: 1,
        startSec: 0.25,
        endSec: 3,
        loop: 1,
        glideMs: 80,
        warblePct: 60,
        tuneToRecord: 1,
      },
    },
  },
  {
    id: "theremin-gramophone-moan",
    patch: {
      name: "Gramophone Moan",
      engine: "theremin",
      schemaVersion: 1,
      params: { vibratoRateHz: 5.5, vibratoDepthCents: 35, portamentoMs: 180, tuneToRecord: 1 },
    },
  },
  {
    id: "theremin-cold-draught",
    patch: {
      name: "Cold Draught",
      engine: "theremin",
      schemaVersion: 1,
      params: { vibratoRateHz: 3, vibratoDepthCents: 10, portamentoMs: 500, tuneToRecord: 1 },
    },
  },
  {
    id: "theremin-candle-flicker",
    patch: {
      name: "Candle Flicker",
      engine: "theremin",
      schemaVersion: 1,
      params: { vibratoRateHz: 8, vibratoDepthCents: 20, portamentoMs: 40, tuneToRecord: 1 },
    },
  },
  {
    id: "music-box-nursery-dust",
    patch: {
      name: "Nursery Dust",
      engine: "music-box",
      schemaVersion: 1,
      params: { fmRatio: 3.5, fmDepthPct: 30, decayMs: 1800, tuneToRecord: 1 },
    },
  },
  {
    id: "music-box-wound-too-tight",
    patch: {
      name: "Wound Too Tight",
      engine: "music-box",
      schemaVersion: 1,
      params: { fmRatio: 5, fmDepthPct: 65, decayMs: 900, tuneToRecord: 1 },
    },
  },
  {
    id: "music-box-attic-lullaby",
    patch: {
      name: "Attic Lullaby",
      engine: "music-box",
      schemaVersion: 1,
      params: { fmRatio: 2, fmDepthPct: 15, decayMs: 3200, tuneToRecord: 1 },
    },
  },
  {
    id: "parlour-organ-sunday-parlour",
    patch: {
      name: "Sunday Parlour",
      engine: "parlour-organ",
      schemaVersion: 1,
      params: {
        drawbar1: 8,
        drawbar2: 6,
        drawbar3: 8,
        drawbar4: 4,
        drawbar5: 2,
        drawbar6: 0,
        drawbar7: 0,
        drawbar8: 0,
        drawbar9: 0,
        tuneToRecord: 1,
      },
    },
  },
  {
    id: "parlour-organ-draped-in-crepe",
    patch: {
      name: "Draped in Crepe",
      engine: "parlour-organ",
      schemaVersion: 1,
      params: {
        drawbar1: 8,
        drawbar2: 8,
        drawbar3: 5,
        drawbar4: 3,
        drawbar5: 1,
        drawbar6: 1,
        drawbar7: 0,
        drawbar8: 0,
        drawbar9: 0,
        tuneToRecord: 1,
      },
    },
  },
  {
    id: "parlour-organ-reed-and-lamp-oil",
    patch: {
      name: "Reed and Lamp Oil",
      engine: "parlour-organ",
      schemaVersion: 1,
      params: {
        drawbar1: 4,
        drawbar2: 0,
        drawbar3: 7,
        drawbar4: 0,
        drawbar5: 6,
        drawbar6: 3,
        drawbar7: 5,
        drawbar8: 2,
        drawbar9: 4,
        tuneToRecord: 1,
      },
    },
  },
  {
    id: "ether-pad-breath-on-the-glass",
    patch: {
      name: "Breath on the Glass",
      engine: "ether-pad",
      schemaVersion: 1,
      params: { detuneCents: 12, cutoffHz: 2400, sweepRateHz: 0.2, attackMs: 1500, tuneToRecord: 1 },
    },
  },
  {
    id: "ether-pad-cold-spot",
    patch: {
      name: "Cold Spot",
      engine: "ether-pad",
      schemaVersion: 1,
      params: { detuneCents: 28, cutoffHz: 1200, sweepRateHz: 0.08, attackMs: 3000, tuneToRecord: 1 },
    },
  },
  {
    id: "ether-pad-candle-haze",
    patch: {
      name: "Candle Haze",
      engine: "ether-pad",
      schemaVersion: 1,
      params: { detuneCents: 6, cutoffHz: 4500, sweepRateHz: 0.6, attackMs: 600, tuneToRecord: 1 },
    },
  },
  {
    id: "upright-bass-cellar-floor",
    patch: {
      name: "Cellar Floor",
      engine: "upright-bass",
      schemaVersion: 1,
      params: { subLevelPct: 70, pluckCutoffHz: 900, decayMs: 700, tuneToRecord: 1 },
    },
  },
  {
    id: "upright-bass-creaking-stair",
    patch: {
      name: "Creaking Stair",
      engine: "upright-bass",
      schemaVersion: 1,
      params: { subLevelPct: 35, pluckCutoffHz: 2200, decayMs: 400, tuneToRecord: 1 },
    },
  },
  {
    id: "upright-bass-damp-wall",
    patch: {
      name: "Damp Wall",
      engine: "upright-bass",
      schemaVersion: 1,
      params: { subLevelPct: 90, pluckCutoffHz: 500, decayMs: 1400, tuneToRecord: 1 },
    },
  },
];
