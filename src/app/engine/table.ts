// The séance table engine, wired to the real libraries. This is the only module that statically
// imports "tone". The logic lives in tableCore.ts, which takes Tone and the rest as dependencies.
// useTable.ts loads this file with `import("../../engine/table.js")`, so Tone, the drum kit and the
// voices stay out of the shop-floor and turntable bundle. Signalsmith loads on its own, through the
// dynamic import in stretcher.ts, and the regions plugin through the one in PhraseCard.tsx.

import * as Tone from "tone";
import { createDrumKit } from "./drums.js";
import * as room from "./room.js";
import { loadStems } from "./stems.js";
import { BufferVoice, StretchVoice, renderSlices } from "./stretcher.js";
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
    renderSlices,
  };
}

/** Builds the table engine. Starts loading stems at once; makes no sound until play() or playPad(). */
export function createTable(options: TableOptions, overrides: Partial<TableDeps> = {}): TableEngine {
  return createTableCore({ ...realDeps(), ...overrides }, options);
}

// Assigned to the exported function so the bundler keeps the marker string in the table chunk.
createTable.chunkMarker = __GRAMOPHANTOM_TABLE_CHUNK__;
