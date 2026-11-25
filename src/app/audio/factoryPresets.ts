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
];
