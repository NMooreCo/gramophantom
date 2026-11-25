// Pure "what plays when" for a bounce: every event's absolute time in seconds. No I/O, no clock, no Web Audio.
// The live player (engine/synthPlayer.ts) and the bounce share notesAtStep, so both pick the same notes.
import { STEPS, stepSeconds, voicesAt } from "./grid.js";
import type { DrumVoice } from "./grid.js";
import { STEPS_PER_BAR, rollSteps } from "./rollNotes.js";
import type { RollNote, SynthPart } from "./rollNotes.js";
import { isEmptyScene, sceneLengthBars } from "./sceneModel.js";
import type { Scene, SceneSlot } from "./sceneModel.js";
import { sectionBarPlan } from "./songTimeline.js";
import type { Section, Song } from "./songTimeline.js";
import { resolvePadRef } from "./padStepRow.js";
import { sectionMutesOf } from "./trackPlan.js";
import { followNote } from "./chords.js";
import { isDropBar } from "./transitions.js";
import type { RecordKey } from "./recordKey.js";
import type { PadBank } from "./padBank.js";

/** What the schedule needs beyond the Song (the-program). Absent: song-builder behaviour. */
export interface ScheduleContext {
  /** With banks, a pad cell plays only when it resolves to a filled Pad. */
  banks?: readonly PadBank[];
  /** the-program R17.8: the Record_Key the Chords shift notes in. */
  key?: RecordKey | null;
  /** the-program R19.4, R20.2: the live voice Lane a Drop keeps; null or absent means no Drop. */
  voiceLane?: string | null;
}

export interface StartedNote {
  partIndex: number;
  note: RollNote;
}

/** The Scene's length in steps: the longest part in bars, at least 1 bar (same rule as sceneLengthBars). */
export function sceneSteps(parts: readonly SynthPart[]): number {
  const bars = parts.reduce((max, p) => Math.max(max, p.bars), 1);
  return bars * STEPS_PER_BAR;
}

/**
 * Notes that start at this step of the Scene, from every unmuted part. A part's roll repeats to fill
 * the Scene, so a note fires when its step equals (counter mod the part's length in steps).
 */
export function notesAtStep(parts: readonly SynthPart[], counter: number): StartedNote[] {
  const out: StartedNote[] = [];
  const c = Number.isInteger(counter) && counter >= 0 ? counter : 0;
  parts.forEach((part, partIndex) => {
    if (part.mute) return;
    const local = c % rollSteps(part.bars);
    for (const note of part.notes) {
      if (note.step === local) out.push({ partIndex, note });
    }
  });
  return out;
}

export type ScheduledEvent =
  | {
      atSeconds: number;
      kind: "synth";
      partIndex: number;
      pitch: number;
      velocity: number;
      durationSeconds: number;
    }
  | { atSeconds: number; kind: "pad"; bankId: string; padIndex: number }
  | { atSeconds: number; kind: "drum"; voice: DrumVoice };

export interface SectionBoundary {
  atSeconds: number;
  sectionIndex: number;
  sceneIndex: number;
}

export interface BounceSchedule {
  events: ScheduledEvent[];
  sections: SectionBoundary[];
  totalSeconds: number;
}

function emptySchedule(): BounceSchedule {
  return { events: [], sections: [], totalSeconds: 0 };
}

/** Events of one Section starting at `startStep` on the song's step clock; `bars` bars long. */
function sectionEvents(
  scene: Scene | null,
  bars: number,
  startStep: number,
  secs: number,
  section?: Section,
  banks?: readonly PadBank[],
  key: RecordKey | null = null,
  /** Steps from the Section's start that a Drop silences (0 for none). */
  dropSteps = 0,
): ScheduledEvent[] {
  if (scene === null || isEmptyScene(scene)) return [];
  const out: ScheduledEvent[] = [];
  const total = bars * STEPS;
  const sceneLen = sceneLengthBars(scene) * STEPS;
  const sectionEnd = (startStep + total) * secs;
  const withOverrides = section !== undefined && section.overrides !== undefined;
  const mutedBanks = section?.overrides?.trackMutes === undefined ? null : sectionMutesOf(section).banks;
  for (let g = 0; g < total; g++) {
    const at = (startStep + g) * secs;
    if (g < dropSteps) continue; // R20.2: only the voice Lane plays in a Drop bar

    const plan = withOverrides ? sectionBarPlan(section, scene, Math.floor(g / STEPS)) : null;
    for (const { partIndex, note } of notesAtStep(scene.parts, g % sceneLen)) {
      if (plan !== null && plan.mutedParts.has(partIndex)) continue;
      // The same pure shift and Bar-line cut as the live Sequence (R17.8).
      const played = followNote(scene.parts[partIndex] as SynthPart, note, g, section?.chords ?? null, key);
      out.push({
        atSeconds: at,
        kind: "synth",
        partIndex,
        pitch: played.pitch,
        velocity: note.velocity,
        durationSeconds: Math.max(0, Math.min(played.length * secs, sectionEnd - at)),
      });
    }
    const pad = scene.padSteps[g % STEPS] ?? null;
    if (pad !== null && mutedBanks?.has(pad.bank) !== true && (banks === undefined || resolvePadRef(banks, pad) !== null)) {
      out.push({ atSeconds: at, kind: "pad", bankId: pad.bank, padIndex: pad.pad });
    }
    const drums = plan === null ? scene.pattern : plan.drums;
    if (drums === null) continue;
    for (const voice of voicesAt(drums, g % STEPS)) {
      out.push({ atSeconds: at, kind: "drum", voice });
    }
  }
  return out;
}

function validTempo(tempo: number): boolean {
  return Number.isFinite(tempo) && tempo > 0;
}

/** One Scene played for `bars` bars from time 0. */
export function scheduleScene(scene: Scene, bars: number, tempo: number, ctx: ScheduleContext = {}): BounceSchedule {
  if (!validTempo(tempo) || !Number.isInteger(bars) || bars < 1) return emptySchedule();
  const secs = stepSeconds(tempo);
  const events = sectionEvents(scene, bars, 0, secs, undefined, ctx.banks);
  events.sort((a, b) => a.atSeconds - b.atSeconds);
  return {
    events,
    sections: [{ atSeconds: 0, sectionIndex: 0, sceneIndex: 0 }],
    totalSeconds: bars * STEPS * secs,
  };
}

/** A whole Song: each Section restarts its Scene's step counter at 0. */
export function scheduleSong(song: Song, scenes: readonly SceneSlot[], tempo: number, ctx: ScheduleContext = {}): BounceSchedule {
  if (!validTempo(tempo)) return emptySchedule();
  const secs = stepSeconds(tempo);
  const events: ScheduledEvent[] = [];
  const sections: SectionBoundary[] = [];
  let cursor = 0;
  song.forEach((section, sectionIndex) => {
    sections.push({ atSeconds: cursor * secs, sectionIndex, sceneIndex: section.sceneIndex });
    const drop = isDropBar(song, sectionIndex, 0, ctx.voiceLane ?? null) ? STEPS : 0;
    events.push(...sectionEvents(scenes[section.sceneIndex] ?? null, section.bars, cursor, secs, section, ctx.banks, ctx.key ?? null, drop));
    cursor += section.bars * STEPS;
  });
  events.sort((a, b) => a.atSeconds - b.atSeconds);
  return { events, sections, totalSeconds: cursor * secs };
}
