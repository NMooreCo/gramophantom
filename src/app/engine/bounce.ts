// Offline bounce: renders a Scene or a whole Song to a mono 48 kHz 24-bit WAV.
// Every dependency that touches Web Audio is injected, so a test can run the whole path with a fake
// context. Nothing here decides rights: the caller passes only the WAV stems the Export_Offer lists.
import { sliceSelection } from "../audio/chop.js";
import type { PhraseSelection } from "../audio/chop.js";
import { scheduleScene, scheduleSong } from "../audio/bounceSchedule.js";
import type { BounceSchedule, ScheduledEvent } from "../audio/bounceSchedule.js";
import { peakGuard, peakGuardCommon } from "../audio/level.js";
import type { Patch } from "../audio/patchSchema.js";
import type { RecordKey } from "../audio/recordKey.js";
import { sceneLengthBars } from "../audio/sceneModel.js";
import type { Scene, SceneSlot } from "../audio/sceneModel.js";
import type { Song } from "../audio/songTimeline.js";
import { writeWav, writeWavChannels } from "../audio/wav.js";
import type { DrumVoice } from "../audio/grid.js";
import { isAudible, effectiveMix } from "../lib/seance.js";
import type { Mix } from "../lib/seance.js";
import type { MasterChain } from "./masterChain.js";
import type { OfflineDrumKit } from "./offlineDrums.js";
import { isUnitRate } from "./stretcher.js";
import type { RenderSlicesInput, Voice } from "./stretcher.js";
import type { SynthPart, SynthPartDeps } from "./synthVoices.js";
import { stretchOrBuffer } from "./voiceFallback.js";
import type { PadBank } from "../audio/padBank.js";
import type { GuestEntry } from "../audio/guestEntry.js";
import { resolvePadRef } from "../audio/padStepRow.js";
import { sectionMutesOf } from "../audio/trackPlan.js";
import { scheduleTransitions } from "../audio/transitions.js";
import type { BandOption } from "../audio/transitions.js";
import type { BounceTrackId } from "../audio/stemPartition.js";
import { createTapeStage, loudestPeak, playRiser } from "./transitionNodes.js";
import { padVoicePlan } from "../audio/padVoice.js";
import { cutSlice, startPadVoice, voiceBuffer } from "./padVoices.js";
import type { DeskMix, MixTrackId } from "../audio/deskModel.js";
import { needsDesk, outputPlan, resolveMix } from "../audio/mixParams.js";
import type { OutputPlan } from "../audio/mixParams.js";
import { audibleGuests } from "../audio/guestProvenance.js";
import { soundingStrips } from "../audio/mixTracks.js";
import { buildOfflineDesk } from "./deskOffline.js";

export const BOUNCE_SAMPLE_RATE = 48000;
export const BOUNCE_LIMIT_SECONDS = 600;
/** Ramp at the end of a stem lane, so a section change never clicks. */
export const LANE_FADE = 0.01;
/** Fade at each end of a pad hit, same as the live table's PAD_FADE. */
export const BOUNCE_PAD_FADE = 0.003;

// ---------------------------------------------------------------------------
// Pure helpers for the UI

/** Seconds as m:ss, rounded up so a length just over a limit never reads as the limit. */
export function formatLength(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function bounceLimit(seconds: number): { ok: boolean; limitSeconds: number; message: string | null } {
  if (Number.isFinite(seconds) && seconds <= BOUNCE_LIMIT_SECONDS) {
    return { ok: true, limitSeconds: BOUNCE_LIMIT_SECONDS, message: null };
  }
  return {
    ok: false,
    limitSeconds: BOUNCE_LIMIT_SECONDS,
    message: `This bounce is ${formatLength(seconds)} long. The limit is ${formatLength(BOUNCE_LIMIT_SECONDS)}.`,
  };
}

// ---------------------------------------------------------------------------
// Types

export interface OfflineContextLike extends BaseAudioContext {
  startRendering(): Promise<AudioBuffer>;
  suspend(time: number): Promise<void>;
  resume(): Promise<void>;
}

export interface BounceCredits {
  title: string;
  artist: string;
  date: string;
  players: readonly string[];
  archiveCredit: { text: string; url?: string | null };
}

/** mixing-desk R5.8, R8.3: the Mix as read once when the Bounce starts. Absent: the default path. */
export interface DeskInput {
  mix: DeskMix;
  ids: readonly MixTrackId[];
  /** Dry stems: no Level, Pan or Room; only Silent_Strips are skipped. */
  dry?: boolean;
}

/** Where a source connects: a strip's id, or the sum (riser and transition nodes). */
export type RouteId = MixTrackId | "transitions";

/** The offline desk of one render. `input(id)` is the node a source connects to, or null for a Silent_Strip. */
export interface DeskPlan {
  /** Builds the desk nodes once the context and the node in front of the tape stage / master chain exist. */
  build(ctx: BaseAudioContext, dest: AudioNode): { input(id: RouteId): AudioNode | null };
  /** Seconds of Room tail added after the end of the target. */
  tailSeconds: number;
  channels: 1 | 2;
}

export interface BounceInput {
  /** mixing-desk: absent, or a Mix that needs no desk, means the default path. */
  desk?: DeskInput;
  target: { kind: "song" } | { kind: "scene"; sceneIndex: number };
  song: Song;
  scenes: readonly SceneSlot[];
  tempo: number;
  key: RecordKey | null;
  resolvePatch: (patchId: string) => Patch | null;
  /** Only the WAV stems the Export_Offer lists. Never the original, never a withheld stem. */
  stems: ReadonlyMap<string, AudioBuffer>;
  /** guest-spirits R11: decoded guest spirits, keyed `<record id>\u0000<kind>`. Absent or missing: that Pad hit is silent. */
  guestStems?: ReadonlyMap<string, AudioBuffer>;
  /** guest-spirits R13: the Project's Guest_Entries and the records that render silence (names and skips guest Tracks). */
  guests?: readonly GuestEntry[];
  unavailableGuests?: ReadonlySet<string>;
  /** Stem kind -> lock rate, or null when the lane is not locked to a rate. */
  laneRates: ReadonlyMap<string, number | null>;
  credits: BounceCredits;
  /** the-program R5: the Project's Pad_Banks. Absent: no Pad plays. */
  banks?: readonly PadBank[];
}

export interface BounceDeps {
  /** `channels` is passed only on the desk path; the default path calls it with two arguments. */
  createContext(length: number, sampleRate: number, channels?: number): OfflineContextLike;
  createBufferVoice(ctx: BaseAudioContext, buffer: AudioBuffer): Voice;
  createStretchVoice(ctx: BaseAudioContext, channels: Float32Array[], rate: number): Promise<Voice>;
  renderSlices(ctx: BaseAudioContext, input: RenderSlicesInput): Promise<AudioBuffer[]>;
  createSynthPart(ctx: BaseAudioContext, destination: AudioNode, deps: SynthPartDeps): SynthPart;
  createOfflineDrumKit(ctx: BaseAudioContext, destination: AudioNode): OfflineDrumKit;
  createMasterChain(ctx: BaseAudioContext): MasterChain;
}

export interface BounceHooks {
  /** Whole percent 0..100. */
  onProgress(percent: number): void;
  signal?: AbortSignal;
}

export type BounceRefusal = "too-long" | "empty" | "cancelled" | "failed" | "refused";

/** the-program R21: the Track a stem render builds sources for; null builds every Track. */
export interface RenderOptions {
  only: BounceTrackId | null;
  /** True: through the master chain (the full bounce). False: the plain sum (each stem, R21.7). */
  chain: boolean;
}
export const FULL_RENDER: RenderOptions = { only: null, chain: true };

export type BounceResult =
  | { ok: true; wav: Uint8Array; seconds: number; gainDb: number }
  | { ok: false; reason: BounceRefusal; message: string };

const fail = (reason: BounceRefusal, message: string): BounceResult => ({ ok: false, reason, message });

// ---------------------------------------------------------------------------
// Planning (no context needed)

export interface SectionPlan {
  atSeconds: number;
  endSeconds: number;
  scene: Scene | null;
  /** the-program R14.5, R14.7: Lanes the Section mutes on top of its Scene. */
  mutedLanes: ReadonlySet<string>;
  /** the-program R20.2: end of the Drop bar that opens the Section (only the voice Lane plays), or null. */
  dropUntil: number | null;
}

/** The band Lane a riser is made from: "band" when the bounce has that stem; each Section plays its Scene's phrase window. */
function bandOptionOf(input: BounceInput): BandOption | null {
  if (!input.stems.has("band")) return null;
  return { lane: "band", phrase: (i) => liveScene(input.scenes[input.song[i]?.sceneIndex ?? -1])?.phrase ?? null };
}

/** The voice Lane a Drop keeps: "voice" when the bounce has that stem. */
function voiceLaneOf(input: BounceInput): string | null {
  return input.stems.has("voice") ? "voice" : null;
}

function liveScene(slot: SceneSlot | undefined): Scene | null {
  // A scene with only default lanes still plays its stems, so only a missing slot is silent.
  return slot ?? null;
}

function scheduleFor(input: BounceInput): BounceSchedule {
  const banks = input.banks ?? [];
  if (input.target.kind === "song") return scheduleSong(input.song, input.scenes, input.tempo, { banks, key: input.key, voiceLane: voiceLaneOf(input) });
  const index = input.target.sceneIndex;
  const scene = liveScene(input.scenes[index]);
  if (scene === null) return { events: [], sections: [], totalSeconds: 0 };
  const s = scheduleScene(scene, sceneLengthBars(scene), input.tempo, { banks });
  return { ...s, sections: s.sections.map((b) => ({ ...b, sceneIndex: index })) };
}

/** Kinds that sound in a scene: stems we hold, never "original", under the scene's own solo/mute. */
function audibleKinds(scene: Scene, stems: ReadonlyMap<string, AudioBuffer>): string[] {
  const solo: string[] = [];
  const mute: string[] = [];
  for (const [kind, lane] of Object.entries(scene.lanes)) {
    if (lane.solo) solo.push(kind);
    if (lane.mute) mute.push(kind);
  }
  const missing = Object.keys(scene.lanes).filter((k) => !stems.has(k));
  const mix: Mix = effectiveMix({ solo, mute }, missing);
  return [...stems.keys()].filter((k) => k !== "original" && isAudible(mix, k));
}

function planSections(schedule: BounceSchedule, input: BounceInput): SectionPlan[] {
  const drops =
    input.target.kind === "song" ? scheduleTransitions(input.song, input.tempo, { voiceLane: voiceLaneOf(input) }).filter((e) => e.kind === "drop") : [];
  return schedule.sections.map((b, i) => ({
    dropUntil: drops.find((d) => d.sectionIndex === b.sectionIndex)?.endSeconds ?? null,
    atSeconds: b.atSeconds,
    endSeconds: schedule.sections[i + 1]?.atSeconds ?? schedule.totalSeconds,
    scene: liveScene(input.scenes[b.sceneIndex]),
    mutedLanes: input.target.kind === "song" ? sectionMutesOf(input.song[b.sectionIndex]).lanes : new Set<string>(),
  }));
}

function laneKindsOf(plan: SectionPlan, stems: ReadonlyMap<string, AudioBuffer>): string[] {
  return plan.scene === null ? [] : audibleKinds(plan.scene, stems).filter((k) => !plan.mutedLanes.has(k));
}

function hasAudibleContent(schedule: BounceSchedule, plans: readonly SectionPlan[], input: BounceInput): boolean {
  if (schedule.events.length > 0) return true;
  return plans.some((p) => laneKindsOf(p, input.stems).length > 0);
}

// ---------------------------------------------------------------------------
// Rendering

interface PhraseMaterial {
  window: AudioBuffer | null;
  pads: AudioBuffer[];
}

function phraseKey(p: PhraseSelection & { kind: string }): string {
  return `${p.kind}|${p.start}|${p.end}`;
}

function sectionIndexAt(plans: readonly SectionPlan[], at: number): number {
  let found = 0;
  plans.forEach((p, i) => {
    if (p.atSeconds <= at + 1e-9) found = i;
  });
  return found;
}

/**
 * The desk plan of a render, or undefined on the default path (no `input.desk`, or the Mix needs no desk).
 * Mixed: Level, Pan and Room per strip, mono unless Pan or a Room asks for two channels, plus the Room tail.
 * Dry: only Silent_Strips are skipped, mono, no tail.
 */
export function deskPlanFor(
  input: BounceInput,
  schedule: BounceSchedule,
  plans: readonly SectionPlan[],
  opts: RenderOptions,
): DeskPlan | undefined {
  const desk = input.desk;
  if (desk === undefined) return undefined;
  const laneKinds = [...new Set(plans.flatMap((p) => laneKindsOf(p, input.stems)))];
  const sounding = soundingStrips(schedule.events, laneKinds, input.banks ?? [], input.unavailableGuests ?? new Set<string>(), opts.only ?? undefined);
  const params = resolveMix(desk.mix, desk.ids);
  const dry = desk.dry === true;
  if (dry) {
    if (!params.strips.some((s) => sounding.has(s.id) && s.silent !== null)) return undefined;
    return { build: (ctx, dest) => buildOfflineDesk(ctx, dest, { params, sounding, dry, applyMaster: false }), tailSeconds: 0, channels: 1 };
  }
  // The master level applies to the full Bounce only, never to a stem file (mixing-desk R8.2).
  const applyMaster = opts.chain;
  const effective = applyMaster ? params : { ...params, master: 1 };
  if (!needsDesk(effective, sounding)) return undefined;
  const out = outputPlan(effective, sounding);
  return {
    build: (ctx, dest) => buildOfflineDesk(ctx, dest, { params: effective, sounding, dry, applyMaster }),
    tailSeconds: out.tailSeconds,
    channels: out.channels,
  };
}

/** Renders the mono samples of the whole target (or of one Track). Null when cancelled. */
async function renderSamples(
  input: BounceInput,
  deps: BounceDeps,
  hooks: BounceHooks,
  schedule: BounceSchedule,
  plans: SectionPlan[],
  opts: RenderOptions,
): Promise<Float32Array | null> {
  return (await renderBuffer(input, deps, hooks, schedule, plans, opts))?.getChannelData(0) ?? null;
}

/** Renders every channel of the target (or of one Track). Null when cancelled. */
export async function renderChannels(
  input: BounceInput,
  deps: BounceDeps,
  hooks: BounceHooks,
  planned: { schedule: BounceSchedule; plans: SectionPlan[] },
  opts: RenderOptions,
): Promise<Float32Array[] | null> {
  const buffer = await renderBuffer(input, deps, hooks, planned.schedule, planned.plans, opts);
  if (buffer === null) return null;
  const out: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) out.push(buffer.getChannelData(c));
  return out;
}

/** Renders the whole target (or one Track) into a buffer. Null when cancelled. */
async function renderBuffer(
  input: BounceInput,
  deps: BounceDeps,
  hooks: BounceHooks,
  schedule: BounceSchedule,
  plans: SectionPlan[],
  opts: RenderOptions,
): Promise<AudioBuffer | null> {
  const wants = (track: BounceTrackId): boolean => opts.only === null || opts.only === track;
  const seconds = schedule.totalSeconds;
  const d = deskPlanFor(input, schedule, plans, opts);
  const ctx =
    d === undefined
      ? deps.createContext(Math.ceil(seconds * BOUNCE_SAMPLE_RATE), BOUNCE_SAMPLE_RATE)
      : deps.createContext(Math.ceil((seconds + d.tailSeconds) * BOUNCE_SAMPLE_RATE), BOUNCE_SAMPLE_RATE, d.channels);
  const master = opts.chain ? deps.createMasterChain(ctx) : { input: ctx.destination as AudioNode, output: null };
  if (master.output !== null) master.output.connect(ctx.destination);
  // the-program R20: the Song's transitions, from the same pure schedule the live table uses.
  const effects = input.target.kind === "song" ? scheduleTransitions(input.song, input.tempo, { voiceLane: voiceLaneOf(input), band: bandOptionOf(input) }) : [];
  const tapeStops = effects.filter((e) => e.kind === "tape-stop");
  let dest: AudioNode = master.input;
  if (tapeStops.length > 0) {
    const stage = createTapeStage(ctx);
    stage.output.connect(master.input);
    dest = stage.input;
    for (const e of tapeStops) stage.schedule(e, 0);
  }
  // mixing-desk: on the default path every source connects to `dest`, exactly as before. A desk routes each
  // source to its strip, and null means a Silent_Strip: its source is not built.
  const desk = d?.build(ctx, dest);
  const route = (id: RouteId): AudioNode | null => (desk === undefined ? dest : desk.input(id));
  const loud = loudestPeak(input.stems.values());
  if (wants("transitions")) {
    const riserDest = route("transitions");
    if (riserDest !== null) for (const e of effects) if (e.kind === "riser") playRiser(ctx, riserDest, e, 0, loud, input.stems.get("band") ?? null);
  }

  // Phrase material, once per distinct phrase.
  const material = new Map<string, Promise<PhraseMaterial>>();
  const materialFor = (scene: Scene): Promise<PhraseMaterial> => {
    const phrase = scene.phrase;
    if (phrase === null) return Promise.resolve({ window: null, pads: [] });
    const key = phraseKey(phrase);
    let m = material.get(key);
    if (m === undefined) {
      m = (async (): Promise<PhraseMaterial> => {
        const stem = input.stems.get(phrase.kind);
        if (stem === undefined || phrase.kind === "original") return { window: null, pads: [] };
        const channels: Float32Array[] = [];
        for (let c = 0; c < stem.numberOfChannels; c++) channels.push(stem.getChannelData(c));
        const locked = scene.lanes[phrase.kind]?.locked === true;
        const lane = input.laneRates.get(phrase.kind);
        const rate = locked && lane !== null && lane !== undefined && Number.isFinite(lane) && lane > 0 ? lane : 1;
        const pads = await deps.renderSlices(ctx, {
          channels,
          sampleRate: stem.sampleRate,
          slices: sliceSelection({ start: phrase.start, end: phrase.end }),
          phraseStart: phrase.start,
          phraseEnd: phrase.end,
          rate,
        });
        const from = Math.max(0, Math.round(phrase.start * stem.sampleRate));
        const to = Math.max(from + 1, Math.round(phrase.end * stem.sampleRate));
        const window = ctx.createBuffer(channels.length, to - from, stem.sampleRate);
        channels.forEach((ch, c) => window.copyToChannel(ch.slice(from, to) as Float32Array<ArrayBuffer>, c));
        return { window, pads };
      })();
      material.set(key, m);
    }
    return m;
  };

  const drumDest = route("drums");
  const kit = drumDest === null ? null : deps.createOfflineDrumKit(ctx, drumDest);
  const sectionMaterial: PhraseMaterial[] = [];
  const sectionParts: (SynthPart | null)[][] = [];

  for (const plan of plans) {
    const scene = plan.scene;
    if (scene === null) {
      sectionMaterial.push({ window: null, pads: [] });
      sectionParts.push([]);
      continue;
    }
    const mat = await materialFor(scene);
    sectionMaterial.push(mat);

    // Stem lanes.
    for (const kind of laneKindsOf(plan, input.stems).filter((k) => wants(`lane:${k}`))) {
      const buffer = input.stems.get(kind);
      if (buffer === undefined) continue;
      const laneDest = route(`lane:${kind}`);
      if (laneDest === null) continue;
      const phrase = scene.phrase;
      const start = phrase === null ? 0 : phrase.start;
      const end = phrase === null ? buffer.duration : phrase.end;
      const rateWanted = input.laneRates.get(kind);
      const locked = scene.lanes[kind]?.locked === true;
      let voice: Voice;
      let rate = 1;
      if (locked && rateWanted !== null && rateWanted !== undefined && Number.isFinite(rateWanted) && rateWanted > 0 && !isUnitRate(rateWanted)) {
        const r = await stretchOrBuffer(deps, ctx, buffer, rateWanted);
        voice = r.voice;
        rate = r.kind === "stretch" ? rateWanted : 1;
      } else {
        voice = deps.createBufferVoice(ctx, buffer);
      }
      const lane = ctx.createGain();
      voice.connect(lane);
      lane.connect(laneDest);
      const windowLen = (end - start) / rate;
      const count = windowLen > 0 ? Math.ceil((plan.endSeconds - plan.atSeconds) / windowLen - 1e-9) : 1;
      for (let k = 0; k < Math.max(1, count); k++) {
        voice.start(plan.atSeconds + k * windowLen, start);
      }
      const fadeFrom = Math.max(plan.atSeconds, plan.endSeconds - LANE_FADE);
      if (plan.dropUntil !== null && kind !== voiceLaneOf(input)) {
        // The Drop bar: silent from the Section start, back with a 10 ms ramp at the end of the bar.
        // A 1-Bar Section stays silent to its end.
        lane.gain.setValueAtTime(0, plan.atSeconds);
        if (plan.dropUntil < fadeFrom) {
          lane.gain.setValueAtTime(0, plan.dropUntil - LANE_FADE);
          lane.gain.linearRampToValueAtTime(1, plan.dropUntil);
          lane.gain.setValueAtTime(1, fadeFrom);
          lane.gain.linearRampToValueAtTime(0, plan.endSeconds);
        }
      } else {
        lane.gain.setValueAtTime(1, fadeFrom);
        lane.gain.linearRampToValueAtTime(0, plan.endSeconds);
      }
      voice.stop(plan.endSeconds);
    }

    // Synth parts.
    const parts: (SynthPart | null)[] = [];
    scene.parts.forEach((part, partIndex) => {
      if (!wants(`part:${partIndex}`)) {
        parts.push(null);
        return;
      }
      const partDest = route(`part:${partIndex}`);
      if (partDest === null) {
        parts.push(null);
        return;
      }
      const synth = deps.createSynthPart(ctx, partDest, {
        getPatch: () => input.resolvePatch(part.patchId),
        key: () => input.key,
        getSource: (code) => (code === 0 ? mat.window : (mat.pads[code - 1] ?? null)),
      });
      synth.setVolume(part.mute ? 0 : part.volume / 100);
      parts.push(synth);
    });
    sectionParts.push(parts);
  }

  // Events. Bank pad slices, once per lane, times and rate. A locked lane renders at its rate, as live.
  const sliceCache = new Map<string, Promise<AudioBuffer | null>>();
  const sliceFor = (lane: string, start: number, end: number, scene: Scene | null, record?: string): Promise<AudioBuffer | null> => {
    if (record !== undefined) {
      // A borrowed spirit is cut at rate 1 and never follows the host lane lock.
      const g = input.guestStems?.get(`${record}\u0000${lane}`);
      if (g === undefined) return Promise.resolve(null);
      const gKey = `g:${record}|${lane}|${start}|${end}`;
      let gp = sliceCache.get(gKey);
      if (gp === undefined) {
        gp = Promise.resolve(cutSlice(ctx, g, start, end));
        sliceCache.set(gKey, gp);
      }
      return gp;
    }
    const stem = input.stems.get(lane);
    if (stem === undefined || lane === "original") return Promise.resolve(null);
    const wanted = input.laneRates.get(lane);
    const locked = scene?.lanes[lane]?.locked === true;
    const rate = locked && wanted !== null && wanted !== undefined && Number.isFinite(wanted) && wanted > 0 && !isUnitRate(wanted) ? wanted : 1;
    const key = `${lane}|${start}|${end}|${rate}`;
    let p = sliceCache.get(key);
    if (p === undefined) {
      p = (async () => {
        if (rate === 1) return cutSlice(ctx, stem, start, end);
        const channels: Float32Array[] = [];
        for (let c = 0; c < stem.numberOfChannels; c++) channels.push(stem.getChannelData(c));
        try {
          const out = await deps.renderSlices(ctx, { channels, sampleRate: stem.sampleRate, slices: [{ index: 0, key: "A", start, end }], phraseStart: start, phraseEnd: end, rate });
          return out[0] ?? cutSlice(ctx, stem, start, end);
        } catch {
          return cutSlice(ctx, stem, start, end);
        }
      })();
      sliceCache.set(key, p);
    }
    return p;
  };
  const banks = input.banks ?? [];
  for (const ev of schedule.events) {
    if (ev.kind !== "pad" || !wants(`bank:${ev.bankId}`)) continue;
    const pad = resolvePadRef(banks, { bank: ev.bankId, pad: ev.padIndex });
    if (pad === null) continue;
    const slice = await sliceFor(pad.slice.lane, pad.slice.start, pad.slice.end, plans[sectionIndexAt(plans, ev.atSeconds)]?.scene ?? null, pad.slice.record);
    if (slice === null) continue;
    // Sequenced hits play the slice once, exactly as the live Pad_Step_Row does.
    const plan = { ...padVoicePlan(pad.slice, pad.settings), mode: "one-shot" as const, loop: null };
    const padDest = route(pad.slice.record !== undefined ? `guest:${pad.slice.record}` : `bank:${ev.bankId}`);
    if (padDest === null) continue;
    startPadVoice(ctx, padDest, voiceBuffer(ctx, slice, plan), plan, ev.atSeconds);
  }

  for (const ev of schedule.events as ScheduledEvent[]) {
    const si = sectionIndexAt(plans, ev.atSeconds);
    if (ev.kind === "drum") {
      if (wants("drums") && kit !== null) kit.hit(ev.voice as DrumVoice, ev.atSeconds);
    } else if (ev.kind === "pad") {
      // Scheduled above.
    } else {
      const synth = sectionParts[si]?.[ev.partIndex];
      if (synth !== undefined && synth !== null) {
        synth.noteOn(ev.pitch, ev.velocity, ev.atSeconds);
        synth.noteOff(ev.pitch, ev.atSeconds + ev.durationSeconds);
      }
    }
  }
  plans.forEach((p, i) => {
    for (const s of sectionParts[i] ?? []) s?.releaseAll(p.endSeconds);
  });

  // Progress and cancel: suspend every whole second of render time.
  let cancelNow: () => void = () => undefined;
  const cancelled = new Promise<"cancelled">((resolve) => {
    cancelNow = () => resolve("cancelled");
  });
  const signal = hooks.signal;
  if (signal !== undefined) signal.addEventListener("abort", () => cancelNow(), { once: true });

  hooks.onProgress(0);
  let last = 0;
  for (let t = 1; t < Math.floor(seconds - 1e-9) + 1 && t < seconds; t++) {
    void ctx.suspend(t).then(() => {
      if (signal?.aborted === true) {
        cancelNow();
      } else {
        const pct = Math.min(99, Math.floor((t / seconds) * 100));
        if (pct > last) {
          last = pct;
          hooks.onProgress(pct);
        }
      }
      return ctx.resume();
    }).catch(() => undefined);
  }

  const rendering = ctx.startRendering();
  rendering.catch(() => undefined);
  const outcome = await Promise.race([rendering, cancelled]);
  if (outcome === "cancelled" || signal?.aborted === true) return null;
  return outcome;
}

/** The WAV of a render: attenuated only down to -1 dBFS, with the bounce's INFO fields. */
export function wavOf(samples: Float32Array, credits: BounceCredits, title: string): { wav: Uint8Array; gainDb: number } {
  const guarded = peakGuard(samples, -1);
  const url = credits.archiveCredit.url;
  const comment =
    "Transfer: " + credits.archiveCredit.text + (url ? " " + url : "") +
    (credits.players.length > 0 ? ". Players: " + credits.players.join(", ") : "");
  const wav = writeWav(guarded.samples, BOUNCE_SAMPLE_RATE, {
    INAM: title,
    IART: credits.artist,
    ICRD: credits.date,
    ICMT: comment,
  });
  return { wav, gainDb: guarded.gainDb };
}

/**
 * The WAV of a two-channel render (mixing-desk R7.5): one common peak guard on every channel, so the
 * left to right ratio is kept, and the same INFO fields as `wavOf`.
 */
export function wavOfChannels(channels: readonly Float32Array[], credits: BounceCredits, title: string): { wav: Uint8Array; gainDb: number } {
  const guarded = peakGuardCommon(channels, -1);
  const url = credits.archiveCredit.url;
  const comment =
    "Transfer: " + credits.archiveCredit.text + (url ? " " + url : "") +
    (credits.players.length > 0 ? ". Players: " + credits.players.join(", ") : "");
  const wav = writeWavChannels(guarded.channels, BOUNCE_SAMPLE_RATE, {
    INAM: title,
    IART: credits.artist,
    ICRD: credits.date,
    ICMT: comment,
  });
  return { wav, gainDb: guarded.gainDb };
}

async function render(input: BounceInput, deps: BounceDeps, hooks: BounceHooks, schedule: BounceSchedule, plans: SectionPlan[]): Promise<BounceResult> {
  if (deskPlanFor(input, schedule, plans, FULL_RENDER)?.channels === 2) {
    const channels = await renderChannels(input, deps, hooks, { schedule, plans }, FULL_RENDER);
    if (channels === null) return fail("cancelled", "Bounce cancelled. Nothing was saved.");
    const { wav, gainDb } = wavOfChannels(channels, input.credits, input.credits.title);
    hooks.onProgress(100);
    return { ok: true, wav, seconds: schedule.totalSeconds, gainDb };
  }
  const samples = await renderSamples(input, deps, hooks, schedule, plans, FULL_RENDER);
  if (samples === null) return fail("cancelled", "Bounce cancelled. Nothing was saved.");
  const { wav, gainDb } = wavOf(samples, input.credits, input.credits.title);
  hooks.onProgress(100);
  return { ok: true, wav, seconds: schedule.totalSeconds, gainDb };
}

/** What a stem bounce needs: the schedule and the Section plans of a Song, as the full bounce makes them. */
export function planBounce(input: BounceInput): { schedule: BounceSchedule; plans: SectionPlan[]; laneKinds: string[] } {
  const schedule = scheduleFor(input);
  const plans = planSections(schedule, input);
  const laneKinds = [...new Set(plans.flatMap((p) => laneKindsOf(p, input.stems)))];
  return { schedule, plans, laneKinds };
}

/** Renders one Track (or the plain sum with `only: null`) without the master chain. Null when cancelled. */
export function renderTrack(
  input: BounceInput,
  deps: BounceDeps,
  hooks: BounceHooks,
  planned: { schedule: BounceSchedule; plans: SectionPlan[] },
  opts: RenderOptions,
): Promise<Float32Array | null> {
  return renderSamples(input, deps, hooks, planned.schedule, planned.plans, opts);
}

export async function bounce(input: BounceInput, deps: BounceDeps, hooks: BounceHooks): Promise<BounceResult> {
  try {
    if (hooks.signal?.aborted === true) return fail("cancelled", "Bounce cancelled. Nothing was saved.");
    const schedule = scheduleFor(input);
    const plans = planSections(schedule, input);
    // mixing-desk R7.8: a Room tail counts toward the limit.
    const limit = bounceLimit(schedule.totalSeconds + (deskPlanFor(input, schedule, plans, FULL_RENDER)?.tailSeconds ?? 0));
    if (!limit.ok) return fail("too-long", limit.message ?? "This bounce is too long.");
    if (schedule.sections.length === 0 || schedule.totalSeconds <= 0 || !hasAudibleContent(schedule, plans, input)) {
      return fail("empty", "There is nothing to bounce yet. Add sound to the scene or song first.");
    }
    return await render(input, deps, hooks, schedule, plans);
  } catch {
    return fail("failed", "The bounce failed. Nothing was saved, and your project is unchanged.");
  }
}

/** What the Bounce dialog states: the output plan, the stems mode and the guest records heard (mixing-desk R7.4, R10.8). */
export interface OutputDescription {
  plan: OutputPlan;
  mode: "mixed" | "dry";
  /** Ids of the Guest_Records whose audio is in the Bounce, in the Project's guest order. */
  records: string[];
}

/**
 * Pure: the channel count, its cause, the tail and the listed guest records of the full Bounce of `input`,
 * from the same plan the Bounce uses. Reads only `has` and `keys` of `input.stems`, so a keys-only map works.
 */
export function describeOutput(input: BounceInput): OutputDescription {
  const { schedule, plans } = planBounce(input);
  const desk = input.desk;
  const mode = desk?.dry === true ? "dry" : "mixed";
  let plan: OutputPlan = { channels: 1, cause: null, tailSeconds: 0 };
  let silent = new Set<string>();
  if (desk !== undefined) {
    const laneKinds = [...new Set(plans.flatMap((p) => laneKindsOf(p, input.stems)))];
    const sounding = soundingStrips(schedule.events, laneKinds, input.banks ?? [], input.unavailableGuests ?? new Set<string>(), undefined);
    const params = resolveMix(desk.mix, desk.ids);
    silent = new Set(params.strips.filter((s) => s.silent !== null && s.id.startsWith("guest:")).map((s) => s.id.slice("guest:".length)));
    if (mode === "mixed") plan = outputPlan(params, sounding);
  }
  const heard = audibleGuests(schedule.events, input.banks ?? [], input.guests ?? [], input.unavailableGuests ?? new Set<string>(), silent);
  return { plan, mode, records: heard.map((g) => g.id) };
}
