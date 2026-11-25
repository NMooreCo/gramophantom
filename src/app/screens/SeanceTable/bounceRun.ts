// The impure wiring for Bounce: fetch and decode the WAV stems the Export_Offer lists, build the
// BounceInput from the project, run the offline bounce, and deliver the file with its provenance.
// Everything that touches the network, the audio context or the disk is injected, so a test can fake it.
// Nothing here decides rights: `exportOffer` says whether a bounce is offered and which stems may be used.

import { api } from "../../api/index.js";
import type { StemInfo } from "../../api/index.js";
import type { Patch } from "../../audio/patchSchema.js";
import type { RecordKey } from "../../audio/recordKey.js";
import { SCENE_LETTERS } from "../../audio/sceneModel.js";
import type { SceneSlot } from "../../audio/sceneModel.js";
import type { Song } from "../../audio/songTimeline.js";
import type { PadBank } from "../../audio/padBank.js";
import { bounce } from "../../engine/bounce.js";
import type { BounceDeps, BounceInput, BounceResult, OfflineContextLike } from "../../engine/bounce.js";
import { createMasterChain } from "../../engine/masterChain.js";
import { createOfflineDrumKit } from "../../engine/offlineDrums.js";
import * as room from "../../engine/room.js";
import { BufferVoice, renderSlices, StretchVoice } from "../../engine/stretcher.js";
import { createSynthPart } from "../../engine/synthVoices.js";
import { exportOffer } from "../../lib/exportSheet.js";
import type { StemChoice } from "../../lib/exportSheet.js";
import { save as saveBlob } from "../ExportSheet/runExport.js";
import { bounceDeliver } from "./bounceDeliver.js";
import type { BounceOutcome } from "./bounceDeliver.js";
import type { BounceTarget } from "./bounceFileName.js";

/** The parts of a record the bounce reads. */
export interface BounceRecord {
  id?: string | undefined;
  status?: string | undefined;
  title: string;
  artist: string;
  year: number | string;
  stems?: readonly StemInfo[] | undefined;
  sleeve?: { personnel: readonly string[] } | undefined;
  archiveCredit?: { text: string; url?: string | null | undefined } | undefined;
}

/** The WAV stems a bounce may use: exactly the Export_Offer's choices. Empty unless the record is cleared. */
export function bounceChoices(record: BounceRecord): readonly StemChoice[] {
  if (record.id === undefined || record.status === undefined) return [];
  const stems = record.stems;
  return exportOffer({ kind: "record", record: stems === undefined ? { status: record.status } : { status: record.status, stems } })
    .choices;
}

/** Whether "Bounce song" and "Bounce scene" are shown: cleared, with at least one WAV stem choice. */
export function bounceOffered(record: BounceRecord): boolean {
  return bounceChoices(record).length > 0;
}

/** What the bounce reads from the project, at the moment it starts. */
export interface BounceProject {
  scenes: readonly SceneSlot[];
  song: Song;
  tempo: number;
  key: RecordKey | null;
  resolvePatch: (patchId: string) => Patch | null;
  /** Stem kind -> lock rate, or null when the lane is not locked to a rate. */
  laneRates: ReadonlyMap<string, number | null>;
  /** the-program: the Project's Pad_Banks. */
  banks?: readonly PadBank[];
}

export type BounceWhat = { kind: "song" } | { kind: "scene"; sceneIndex: number };

export interface BounceRunDeps {
  /** Fetches one same-origin audio file. */
  fetchFile: (url: string, signal: AbortSignal) => Promise<Blob>;
  decode: (blob: Blob) => Promise<AudioBuffer>;
  bounce: (input: BounceInput, deps: BounceDeps, hooks: { onProgress(percent: number): void; signal?: AbortSignal }) => Promise<BounceResult>;
  bounceDeps: BounceDeps;
  fetchProvenance: (id: string) => Promise<string>;
  save: (fileName: string, data: Blob) => void | Promise<void>;
}

/** The label a target carries in the dialog and the file name. */
export function targetLabel(what: BounceWhat): string {
  return what.kind === "song" ? "song" : `scene ${SCENE_LETTERS[what.sceneIndex] ?? "?"}`;
}

export function fileTarget(what: BounceWhat): BounceTarget {
  return what.kind === "song" ? "song" : { scene: SCENE_LETTERS[what.sceneIndex] ?? "?" };
}

export function creditsOf(record: BounceRecord): BounceInput["credits"] {
  return {
    title: record.title,
    artist: record.artist,
    date: String(record.year),
    players: record.sleeve?.personnel ?? [],
    archiveCredit: record.archiveCredit ?? { text: "", url: null },
  };
}

const FAILED: BounceResult = {
  ok: false,
  reason: "failed",
  message: "The bounce failed. Nothing was saved, and your project is unchanged.",
};
const CANCELLED: BounceResult = { ok: false, reason: "cancelled", message: "Bounce cancelled. Nothing was saved." };

export interface BounceRun {
  start: (signal: AbortSignal, onProgress: (percent: number) => void) => Promise<BounceResult>;
  deliver: (wav: Uint8Array) => Promise<BounceOutcome>;
}

/** The two functions BounceDialog needs. `getProject` is read when the bounce starts. */
export function createBounceRun(
  record: BounceRecord,
  what: BounceWhat,
  getProject: () => BounceProject,
  deps: BounceRunDeps,
): BounceRun {
  const choices = bounceChoices(record);

  async function loadStems(signal: AbortSignal): Promise<Map<string, AudioBuffer>> {
    const loaded = await Promise.all(
      choices.map(async (c) => [c.kind, await deps.decode(await deps.fetchFile(c.url, signal))] as const),
    );
    return new Map(loaded);
  }

  return {
    async start(signal, onProgress) {
      if (choices.length === 0) return FAILED;
      try {
        const stems = await loadStems(signal);
        if (signal.aborted) return CANCELLED;
        const p = getProject();
        const input: BounceInput = {
          target: what.kind === "song" ? { kind: "song" } : { kind: "scene", sceneIndex: what.sceneIndex },
          song: p.song,
          scenes: p.scenes,
          tempo: p.tempo,
          key: p.key,
          resolvePatch: p.resolvePatch,
          stems,
          laneRates: p.laneRates,
          credits: creditsOf(record),
          ...(p.banks === undefined ? {} : { banks: p.banks }),
        };
        return await deps.bounce(input, deps.bounceDeps, { onProgress, signal });
      } catch {
        return signal.aborted ? CANCELLED : FAILED;
      }
    },
    deliver(wav) {
      return bounceDeliver({
        record: { id: record.id ?? "", artist: record.artist, title: record.title, year: record.year },
        target: fileTarget(what),
        wav: new Blob([wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }),
        fetchProvenance: deps.fetchProvenance,
        save: deps.save,
      });
    },
  };
}

/** The real engine builders, on an offline context. */
export function realBounceDeps(): BounceDeps {
  return {
    createContext: (length, sampleRate) => new OfflineAudioContext(1, length, sampleRate) as unknown as OfflineContextLike,
    createBufferVoice: (ctx, buffer) => new BufferVoice(ctx, buffer),
    createStretchVoice: (ctx, channels, rate) => StretchVoice.create(ctx, channels, rate),
    renderSlices,
    createSynthPart,
    createOfflineDrumKit,
    createMasterChain,
  };
}

/** The real wiring: same-origin fetches through the API client, the room's context to decode, the Export_Sheet's save. */
export function realBounceRunDeps(): BounceRunDeps {
  return {
    fetchFile: (url, signal) => api.file(url, signal),
    decode: async (blob) => room.ensure().decodeAudioData(await blob.arrayBuffer()),
    bounce,
    bounceDeps: realBounceDeps(),
    fetchProvenance: (id) => api.provenance(id),
    save: saveBlob,
  };
}
