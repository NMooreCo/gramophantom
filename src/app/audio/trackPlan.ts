// The Program's Tracks, Cell states and Track_Mutes (the-program R12 to R14). Pure: no I/O, no DOM, no clock.
// Drums and Synth_Part mutes stay in `drumsOff` and `mutedParts`; lanes, the original and banks use
// `trackMutes`. setTrackMute hides that split from the UI.
import type { PadBank } from "./padBank.js";
import { bankLetter } from "./padBank.js";
import { isEmptyScene } from "./sceneModel.js";
import type { Scene, SceneSlot } from "./sceneModel.js";
import { sectionBarPlan, setSectionOverrides } from "./songTimeline.js";
import type { Section, SectionBarPlan, Song } from "./songTimeline.js";

export type TrackId = "original" | "drums" | `lane:${string}` | `bank:${string}` | `part:${number}`;
export type TrackKind = "spirit" | "original" | "drums" | "bank" | "part";
export type CellState = "on" | "off" | "empty";

export interface TrackRow {
  id: TrackId;
  name: string;
  kind: TrackKind;
  /** The kind as text, for the row ("spirit", "the record", "drum roll", "pad bank A", "synth"). */
  kindText: string;
  /** Lane kind (for a spirit, the original, or a bank's first filled pad), or null. */
  lane: string | null;
  /** True for a spirit Lane that did not come through cleanly: a hatched row, no toggles. */
  greyed: boolean;
}

export interface ProgramContext {
  scenes: readonly SceneSlot[];
  banks: readonly PadBank[];
  /** The record's spirit Lanes in table order (never "original"). */
  lanes: readonly { kind: string; label: string; greyed: boolean }[];
  hasOriginal: boolean;
}

export const MAX_PART_SLOTS = 4;

/** Rows in the order of R12.2: spirits, the original, the drums, each bank, each part slot any Scene uses. */
export function tracksOf(ctx: ProgramContext): TrackRow[] {
  const rows: TrackRow[] = [];
  for (const l of ctx.lanes) {
    if (l.kind === "original") continue;
    rows.push({ id: `lane:${l.kind}`, name: l.label, kind: "spirit", kindText: "spirit", lane: l.kind, greyed: l.greyed });
  }
  if (ctx.hasOriginal) rows.push({ id: "original", name: "original", kind: "original", kindText: "the record", lane: "original", greyed: false });
  rows.push({ id: "drums", name: "drums", kind: "drums", kindText: "drum roll", lane: null, greyed: false });
  ctx.banks.forEach((b, i) => {
    const lane = b.pads.find((p) => p !== null)?.slice.lane ?? null;
    rows.push({ id: `bank:${b.id}`, name: b.name, kind: "bank", kindText: `pad bank ${bankLetter(i)}`, lane, greyed: false });
  });
  const slots = ctx.scenes.reduce((n, s) => Math.max(n, s?.parts.length ?? 0), 0);
  for (let i = 0; i < Math.min(MAX_PART_SLOTS, slots); i++) {
    rows.push({ id: `part:${i}`, name: `part ${i + 1}`, kind: "part", kindText: "synth", lane: null, greyed: false });
  }
  return rows;
}

/** A Lane plays in the Scene: not muted, and soloed when anything is soloed. The original is muted unless the Scene says otherwise. */
export function laneAudibleInScene(scene: Scene, kind: string): boolean {
  const entries = Object.entries(scene.lanes);
  const state = scene.lanes[kind];
  const muted = state === undefined ? kind === "original" : state.mute;
  if (muted) return false;
  const solos = entries.filter(([, l]) => l.solo).map(([k]) => k);
  return solos.length === 0 || solos.includes(kind);
}

export function isTrackMuted(section: Section, track: TrackId): boolean {
  const o = section.overrides;
  if (track === "drums") return o?.drumsOff === true;
  if (track.startsWith("part:")) return (o?.mutedParts ?? []).includes(Number(track.slice(5)));
  return (o?.trackMutes ?? []).includes(track);
}

/** Whether the Scene gives the Track anything to play. */
export function sceneHasTrack(scene: Scene | null, track: TrackId): boolean {
  if (scene === null || isEmptyScene(scene)) return false;
  if (track === "drums") return scene.pattern.some((row) => row.some((on) => on));
  if (track === "original") return laneAudibleInScene(scene, "original");
  if (track.startsWith("lane:")) return laneAudibleInScene(scene, track.slice(5));
  if (track.startsWith("bank:")) {
    const id = track.slice(5);
    return scene.padSteps.some((c) => c !== null && c.bank === id);
  }
  const i = Number(track.slice(5));
  const p = scene.parts[i];
  return p !== undefined && !p.mute && p.notes.length > 0;
}

/** off beats empty beats on (R12.7, R13.7). */
export function cellState(ctx: ProgramContext, section: Section, track: TrackId): CellState {
  if (isTrackMuted(section, track)) return "off";
  return sceneHasTrack(ctx.scenes[section.sceneIndex] ?? null, track) ? "on" : "empty";
}

/** Sets or clears one Track_Mute of a Section, in the field that holds that Track. */
export function setTrackMute(song: Song, index: number, track: TrackId, muted: boolean): Song {
  const section = song[index];
  if (section === undefined) return song;
  const o = section.overrides ?? {};
  if (track === "drums") {
    const { drumsOff: _d, ...rest } = o;
    return setSectionOverrides(song, index, muted ? { ...rest, drumsOff: true } : rest);
  }
  if (track.startsWith("part:")) {
    const p = Number(track.slice(5));
    const set = new Set(o.mutedParts ?? []);
    if (muted) set.add(p);
    else set.delete(p);
    return setSectionOverrides(song, index, { ...o, mutedParts: [...set] });
  }
  const set = new Set(o.trackMutes ?? []);
  if (muted) set.add(track);
  else set.delete(track);
  return setSectionOverrides(song, index, { ...o, trackMutes: [...set] });
}

export interface SectionMutes {
  /** Lane kinds (and "original") silenced in the Section. */
  lanes: ReadonlySet<string>;
  /** Pad_Bank ids whose Pad_Step_Row hits are silenced in the Section. */
  banks: ReadonlySet<string>;
}

export const NO_SECTION_MUTES: SectionMutes = { lanes: new Set(), banks: new Set() };

export function sectionMutesOf(section: Section | undefined): SectionMutes {
  const tm = section?.overrides?.trackMutes;
  if (tm === undefined || tm.length === 0) return NO_SECTION_MUTES;
  const lanes = new Set<string>();
  const banks = new Set<string>();
  for (const id of tm) {
    if (id === "original") lanes.add("original");
    else if (id.startsWith("lane:")) lanes.add(id.slice(5));
    else if (id.startsWith("bank:")) banks.add(id.slice(5));
  }
  return { lanes, banks };
}

export interface BarPlan extends SectionBarPlan {
  mutedBanks: ReadonlySet<string>;
  mutedLanes: ReadonlySet<string>;
}

/** The plan of one Bar: the song-builder drums and part mutes, plus the Section's lane and bank mutes. */
export function barPlan(section: Section, scene: Scene, bar: number): BarPlan {
  const m = sectionMutesOf(section);
  return { ...sectionBarPlan(section, scene, bar), mutedBanks: m.banks, mutedLanes: m.lanes };
}

/** Drops the Track_Mutes whose Track a Scene lacks (a missing bank), for a Scene change (R13.8). */
export function keepKnownMutes(song: Song, index: number, banks: readonly PadBank[]): Song {
  const tm = song[index]?.overrides?.trackMutes;
  if (tm === undefined) return song;
  const ids = new Set(banks.map((b) => b.id));
  const kept = tm.filter((t) => !t.startsWith("bank:") || ids.has(t.slice(5)));
  if (kept.length === tm.length) return song;
  return setSectionOverrides(song, index, { ...(song[index]?.overrides ?? {}), trackMutes: kept });
}
