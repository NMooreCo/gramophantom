// The impure wiring for Bounce: fetch and decode the WAV stems the Export_Offer lists, build the
// BounceInput from the project, run the offline bounce, and deliver the file with its provenance.
// Everything that touches the network, the audio context or the disk is injected, so a test can fake it.
// Nothing here decides rights: `exportOffer` says whether a bounce is offered and which stems may be used.

import { api } from "../../api/index.js";
import type { RecordDetail, StemInfo } from "../../api/index.js";
import { guestShortTitle } from "../../audio/guestEntry.js";
import type { GuestEntry } from "../../audio/guestEntry.js";
import { silentHitsText } from "../../audio/guestProvenance.js";
import { bounceKind } from "../../audio/songTag.js";
import { planBounce } from "../../engine/bounce.js";
import { prepareGuests } from "./guestBounce.js";
import type { GuestPrep } from "./guestBounce.js";
import type { Patch } from "../../audio/patchSchema.js";
import type { RecordKey } from "../../audio/recordKey.js";
import { SCENE_LETTERS } from "../../audio/sceneModel.js";
import type { SceneSlot } from "../../audio/sceneModel.js";
import type { Song } from "../../audio/songTimeline.js";
import type { PadBank } from "../../audio/padBank.js";
import { bounce, describeOutput } from "../../engine/bounce.js";
import type { OutputDescription } from "../../engine/bounce.js";
import { channelStatement, recordsStatement, skippedStatement, STEMS_MASTER_NOTE, stemsStatement, tailStatement } from "./bounceFacts.js";
import type { BounceDeps, BounceInput, BounceResult, OfflineContextLike } from "../../engine/bounce.js";
import type { DeskMix, MixTrackId } from "../../audio/deskModel.js";
import { resolveMix } from "../../audio/mixParams.js";
import { createMasterChain } from "../../engine/masterChain.js";
import { createOfflineDrumKit } from "../../engine/offlineDrums.js";
import * as room from "../../engine/room.js";
import { BufferVoice, renderSlices, StretchVoice } from "../../engine/stretcher.js";
import { createSynthPart } from "../../engine/synthVoices.js";
import { exportOffer } from "../../lib/exportSheet.js";
import type { StemChoice } from "../../lib/exportSheet.js";
import { save as saveBlob } from "../ExportSheet/runExport.js";
import { bounceDeliver } from "./bounceDeliver.js";
import { stemBounce } from "../../engine/stemBounce.js";
import type { StemBounceResult } from "../../engine/stemBounce.js";
import { exportFileName } from "../../lib/fileName.js";
import { NOT_ON_TABLE } from "../ExportSheet/runExport.js";
import { utf8, writeZip } from "../../audio/zip.js";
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
  /** guest-spirits: the Project's Guest_Entries. */
  guests?: readonly GuestEntry[];
  /** mixing-desk: the Mix and the strip ids of the Project. Absent: the default path. */
  mix?: DeskMix;
  deskIds?: readonly MixTrackId[];
}

/** mixing-desk R5.8: the desk input of a run, from the Mix as read at the start. */
function deskOf(p: BounceProject, dry: boolean): Pick<BounceInput, "desk"> {
  if (p.mix === undefined || p.deskIds === undefined) return {};
  return { desk: { mix: p.mix, ids: p.deskIds, ...(dry ? { dry: true } : {}) } };
}

/** mixing-desk R10: the guest record ids whose `guest:<id>` strip is a Silent_Strip. */
export function silentRecords(p: BounceProject): ReadonlySet<string> {
  const out = new Set<string>();
  if (p.mix === undefined || p.deskIds === undefined) return out;
  for (const s of resolveMix(p.mix, p.deskIds).strips) if (s.silent !== null && s.id.startsWith("guest:")) out.add(s.id.slice("guest:".length));
  return out;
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
  /** guest-spirits R11.1: re-checks a guest record with the Worker before the bounce. Absent: every guest is unavailable. */
  fetchRecord?: (id: string) => Promise<RecordDetail>;
}

function is404(e: unknown): boolean {
  return (e as { status?: unknown } | null)?.status === 404;
}

/** Guests are prepared after the host stems load and before the render; null for a Project that borrows nothing. */
async function guestsFor(
  record: BounceRecord,
  p: BounceProject,
  input: BounceInput,
  deps: BounceRunDeps,
  signal: AbortSignal,
  hostText?: string,
): Promise<GuestPrep | { fail: BounceResult } | null> {
  const guests = p.guests ?? [];
  const banks = p.banks ?? [];
  if (guests.length === 0 || banks.length === 0) return null;
  const events = planBounce(input).schedule.events;
  const r = await prepareGuests(
    record.id ?? "",
    guests,
    banks,
    events,
    { fetchRecord: deps.fetchRecord, fetchProvenance: deps.fetchProvenance, fetchFile: deps.fetchFile, decode: deps.decode },
    signal,
    hostText,
    p.mix === undefined || p.deskIds === undefined ? undefined : silentRecords(p),
  );
  if (r.ok) return r;
  if (r.reason === "cancelled") return { fail: CANCELLED };
  return { fail: is404(r.error) ? { ok: false, reason: "refused", message: NOT_ON_TABLE } : FAILED };
}

function withGuests(input: BounceInput, p: BounceProject, prep: GuestPrep): BounceInput {
  return { ...input, guestStems: prep.guestStems, guests: p.guests ?? [], unavailableGuests: prep.unavailable };
}

/** "N pad hits from <short title> were silent because the record is not available", one line per record. */
export function silentLines(prep: GuestPrep | null, guests: readonly GuestEntry[]): string[] {
  if (prep === null) return [];
  const out: string[] = [];
  for (const [id, hits] of prep.silent) {
    const g = guests.find((e) => e.id === id);
    out.push(silentHitsText(hits, guestShortTitle(g?.title ?? "a borrowed record")) + ".");
  }
  return out;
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
  /** Lines the dialog shows once the file is saved: silenced guest pad hits. */
  report?: () => readonly string[];
  /**
   * mixing-desk R7.4, R7.6, R8.5, R8.12, R10.8: the statements the dialog shows before and while the run works.
   * Before the start they come from the Mix as it is now; once the start has read the Mix and prepared the
   * guests they come from that same input, so the listed records match the Provenance_File.
   */
  describe?: (dry: boolean) => readonly string[];
}

/** A stems map that holds only the kinds of the offered choices: `describeOutput` reads `has` and `keys` only. */
function keysOnlyStems(choices: readonly StemChoice[]): Map<string, AudioBuffer> {
  return new Map(choices.map((c) => [c.kind, null as unknown as AudioBuffer] as const));
}

function recordTitles(desc: OutputDescription, guests: readonly GuestEntry[]): string[] {
  return desc.records.map((id) => guestShortTitle(guests.find((g) => g.id === id)?.title ?? "a borrowed record"));
}

/** Never throws: a description that cannot be made is no description. */
function safely(make: () => readonly string[]): readonly string[] {
  try {
    return make();
  } catch {
    return [];
  }
}

/** The two functions BounceDialog needs. `getProject` is read when the bounce starts. */
export function createBounceRun(
  record: BounceRecord,
  what: BounceWhat,
  getProject: () => BounceProject,
  deps: BounceRunDeps,
  songTag?: string,
): BounceRun {
  const choices = bounceChoices(record);
  let prep: GuestPrep | null = null;
  let started: OutputDescription | null = null;

  const inputOf = (p: BounceProject, stems: Map<string, AudioBuffer>): BounceInput => ({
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
    ...(p.guests === undefined ? {} : { guests: p.guests }),
    ...deskOf(p, false),
  });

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
        prep = null;
        started = null;
        let input: BounceInput = {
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
          ...deskOf(p, false),
        };
        const g = await guestsFor(record, p, input, deps, signal);
        if (g !== null && "fail" in g) return g.fail;
        if (g !== null) {
          prep = g;
          input = withGuests(input, p, g);
        }
        try {
          started = describeOutput(input);
        } catch {
          started = null;
        }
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
        fetchProvenance: prep === null ? deps.fetchProvenance : (async () => (prep as GuestPrep).text),
        save: deps.save,
        songTag,
      });
    },
    report: () => silentLines(prep, getProject().guests ?? []),
    describe: () =>
      safely(() => {
        const p = getProject();
        const desc = started ?? describeOutput(inputOf(p, keysOnlyStems(choices)));
        return [channelStatement(desc.plan), tailStatement(desc.plan), recordsStatement(recordTitles(desc, p.guests ?? []))].filter(
          (l): l is string => l !== null,
        );
      }),
  };
}

/** The real engine builders, on an offline context. */
export function realBounceDeps(): BounceDeps {
  return {
    createContext: (length, sampleRate, channels) => new OfflineAudioContext(channels ?? 1, length, sampleRate) as unknown as OfflineContextLike,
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
    fetchRecord: (id) => api.record(id),
  };
}

// ---------------------------------------------------------------------------
// the-program R21, R22: the Stem_Bounce run. The Provenance_File is fetched first (a 404 refuses and
// nothing renders); each Track renders without the master chain; delivery is one ZIP with the
// Provenance_File up to 512 MiB, else separate downloads (and on any zip refusal).

export const ZIP_SOFT_LIMIT = 512 * 1024 * 1024;

export interface StemBounceRunDeps extends BounceRunDeps {
  stemBounce: (input: BounceInput, deps: BounceDeps, hooks: { onProgress(percent: number): void; signal?: AbortSignal }) => Promise<StemBounceResult>;
}

export interface StemBounceRun extends BounceRun {
  /** The lines the dialog shows once the files are saved: per-file gain, skipped Tracks, left-out pad hits. */
  report: () => readonly string[];
}

export function createStemBounceRun(
  record: BounceRecord,
  getProject: () => BounceProject,
  deps: StemBounceRunDeps,
  songTag?: string,
  /** mixing-desk R8.13: read once at the start; true means dry stems. Default: mixed. */
  getDry: () => boolean = () => false,
): StemBounceRun {
  const choices = bounceChoices(record);
  let provenance: string | null = null;
  let prep: GuestPrep | null = null;
  let done: Extract<StemBounceResult, { ok: true }> | null = null;
  let started: { desc: OutputDescription; dry: boolean } | null = null;
  const parts = { artist: record.artist, title: record.title, year: String(record.year) };
  const nameOf = (kind: string, ext: ".wav" | ".txt", guest?: string): string => {
    const g = guest === undefined ? undefined : prep?.names.get(guest);
    const tagged = songTag === undefined ? kind : bounceKind(kind, songTag);
    return exportFileName({ ...(g === undefined ? parts : { artist: g.artist, title: g.title, year: g.year }), kind: tagged }, ext);
  };
  // exportFileName takes .wav or .txt only (fileName.ts is not changed): the zip keeps its cleaned name.
  const zipName = (): string => nameOf("song-stems", ".wav").replace(/\.wav$/, ".zip");

  return {
    async start(signal, onProgress) {
      if (choices.length === 0) return FAILED;
      try {
        try {
          provenance = await deps.fetchProvenance(record.id ?? "");
        } catch (e) {
          const status = (e as { status?: unknown } | null)?.status;
          return status === 404 ? { ok: false, reason: "refused", message: NOT_ON_TABLE } : FAILED;
        }
        const loaded = await Promise.all(choices.map(async (c) => [c.kind, await deps.decode(await deps.fetchFile(c.url, signal))] as const));
        if (signal.aborted) return CANCELLED;
        const p = getProject();
        prep = null;
        started = null;
        const dry = getDry();
        let input: BounceInput = {
          target: { kind: "song" },
          song: p.song,
          scenes: p.scenes,
          tempo: p.tempo,
          key: p.key,
          resolvePatch: p.resolvePatch,
          stems: new Map(loaded),
          laneRates: p.laneRates,
          credits: creditsOf(record),
          ...(p.banks === undefined ? {} : { banks: p.banks }),
          ...deskOf(p, dry),
        };
        const g = await guestsFor(record, p, input, deps, signal, provenance ?? undefined);
        if (g !== null && "fail" in g) return g.fail;
        if (g !== null) {
          prep = g;
          provenance = g.text;
          input = withGuests(input, p, g);
        }
        try {
          started = { desc: describeOutput(input), dry };
        } catch {
          started = null;
        }
        const r = await deps.stemBounce(input, deps.bounceDeps, { onProgress, signal });
        if (!r.ok) return { ok: false, reason: r.reason, message: r.message };
        done = r;
        const worst = r.files.reduce((m, f) => Math.min(m, f.gainDb), 0);
        return { ok: true, wav: new Uint8Array(0), seconds: r.seconds, gainDb: worst };
      } catch {
        return signal.aborted ? CANCELLED : FAILED;
      }
    },
    async deliver() {
      const r = done;
      const text = provenance;
      if (r === null || text === null) return { kind: "failed" };
      const provName = nameOf("provenance", ".txt");
      const wavs = r.files.map((f) => ({ name: nameOf(f.track.kind, ".wav", f.track.guest), bytes: f.wav }));
      const total = wavs.reduce((n, w) => n + w.bytes.length, 0);
      try {
        if (total <= ZIP_SOFT_LIMIT) {
          const zip = writeZip([...wavs, { name: provName, bytes: utf8(text) }]);
          if (zip.ok) {
            await deps.save(zipName(), new Blob([zip.bytes as Uint8Array<ArrayBuffer>], { type: "application/zip" }));
            return { kind: "done" };
          }
        }
        for (const w of wavs) await deps.save(w.name, new Blob([w.bytes as Uint8Array<ArrayBuffer>], { type: "audio/wav" }));
        await deps.save(provName, new Blob([text], { type: "text/plain;charset=utf-8" }));
        return { kind: "done" };
      } catch {
        return { kind: "failed" };
      }
    },
    report() {
      const r = done;
      if (r === null) return [];
      const banks = getProject().banks ?? [];
      const lines = r.files.map((f) => `${f.track.name}: ${f.gainDb === 0 ? "no gain change" : `${f.gainDb.toFixed(1)} dB`}`);
      const idle = r.skipped.filter((t) => t.reason === undefined);
      if (idle.length > 0) lines.push(`Skipped as silent: ${idle.map((t) => t.name).join(", ")}.`);
      const why = skippedStatement(r.skipped);
      if (why !== null) lines.push(why);
      lines.push(...silentLines(prep, getProject().guests ?? []));
      for (const l of r.leftOut) {
        const i = banks.findIndex((b) => b.id === l.bankId);
        lines.push(`${l.hits} pad ${l.hits === 1 ? "hit" : "hits"} from the original left out of bank ${i >= 0 ? String.fromCharCode(65 + i) : "?"}.`);
      }
      return lines;
    },
    describe: (dryNow) =>
      safely(() => {
        const p = getProject();
        const desc =
          started?.desc ??
          describeOutput({
            target: { kind: "song" },
            song: p.song,
            scenes: p.scenes,
            tempo: p.tempo,
            key: p.key,
            resolvePatch: p.resolvePatch,
            stems: keysOnlyStems(choices),
            laneRates: p.laneRates,
            credits: creditsOf(record),
            ...(p.banks === undefined ? {} : { banks: p.banks }),
            ...(p.guests === undefined ? {} : { guests: p.guests }),
            ...deskOf(p, dryNow),
          });
        const mode = started === null ? (dryNow ? "dry" : "mixed") : started.dry ? "dry" : "mixed";
        return [stemsStatement(mode), STEMS_MASTER_NOTE, recordsStatement(recordTitles(desc, p.guests ?? []))].filter(
          (l): l is string => l !== null,
        );
      }),
  };
}

export function realStemBounceRunDeps(): StemBounceRunDeps {
  return { ...realBounceRunDeps(), stemBounce };
}
