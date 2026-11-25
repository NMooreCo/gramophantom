// The séance table engine, wired to the real libraries. This is the only module that statically
// imports "tone". The logic lives in tableCore.ts, which takes Tone and the rest as dependencies.
// useTable.ts loads this file with `import("../../engine/table.js")`, so Tone, the drum kit and the
// voices stay out of the shop-floor and turntable bundle. Signalsmith loads on its own, through the
// dynamic import in stretcher.ts, and the regions plugin through the one in PhraseCard.tsx.

import * as Tone from "tone";
import { createDrumKit } from "./drums.js";
import { createPadSequence } from "./padStepPlayer.js";
import * as room from "./room.js";
import { loadStems } from "./stems.js";
import { BufferVoice, StretchVoice, renderSlices } from "./stretcher.js";
import { createMasterChain } from "./masterChain.js";
import { createTapeStage } from "./transitionNodes.js";
import { createSynthSequence } from "./synthPlayer.js";
import { createSynthPart } from "./synthVoices.js";
import { createTableCore } from "./tableCore.js";
import type { TableDeps, TableEngine, TableOptions } from "./tableCore.js";

export type {
  PhraseRequest,
  PhraseResult,
  TableDeps,
  TableEngine,
  TableOptions,
  TableState,
  TrackState,
} from "./tableCore.js";

/** scripts/check-bundle.ts looks for this string to report which chunk holds Tone and the table. */
export const __GRAMOPHANTOM_TABLE_CHUNK__ = "__GRAMOPHANTOM_TABLE_CHUNK__";

function realDeps(): TableDeps {
  return {
    tone: Tone,
    room,
    loadStems,
    createBufferVoice: (ctx, buffer) => new BufferVoice(ctx, buffer),
    createStretchVoice: (ctx, channels, rate) => StretchVoice.create(ctx, channels, rate),
    createKit: (destination, getPattern, onStep) => createDrumKit(Tone, destination, getPattern, { onStep }),
    createPadSequence: (getRow, firePad) => createPadSequence(Tone, getRow, firePad),
    createSynthSequence: (getParts, noteOn, noteOff, getChords) =>
      createSynthSequence(Tone, getChords === undefined ? { getParts, noteOn, noteOff } : { getParts, noteOn, noteOff, getChords }),
    renderSlices,
    createTapeStage,
    createSynthPart,
    createMasterChain,
  };
}

/** Builds the table engine. Starts loading stems at once; makes no sound until play() or playPad(). */
export function createTable(options: TableOptions, overrides: Partial<TableDeps> = {}): TableEngine {
  const engine = createTableCore({ ...realDeps(), ...overrides }, options);
  // Development builds only: Vite turns this condition into `false` in production and drops the
  // block, marker included. scripts/check-bundle.ts fails a build that still holds the marker.
  if (import.meta.env.DEV) {
    (window as unknown as { __gpTable?: unknown }).__gpTable = {
      engine,
      padMeter: () => engine.padMeter(),
      marker: "__GRAMOPHANTOM_DEV_ONLY__",
    };
  }
  return engine;
}

// Assigned to the exported function so the bundler keeps the marker string in the table chunk.
createTable.chunkMarker = __GRAMOPHANTOM_TABLE_CHUNK__;
