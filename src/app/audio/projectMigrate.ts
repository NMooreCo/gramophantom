// Schema version 1 to 2 (the-program R6). Pure: no I/O, no clock, no random source.
//
// One Pad_Bank per distinct Phrase_Selection, in order of first appearance by Scene slot. The 8
// slices of a phrase go to Pads 9 to 16 (indexes 8..15) so each keeps its Pad_Key (A S D F J K L ;),
// and a cell that held n (1..8) becomes { bank, pad: 7 + n }.
import { PAD_KEYS, sliceSelection } from "./chop.js";
import { FACTORY_PRESETS } from "./factoryPresets.js";
import { bankLetter, defaultPadSettings, emptyBank } from "./padBank.js";
import type { Pad, PadBank } from "./padBank.js";
import type { PadRef } from "./padStepRow.js";
import { DEFAULT_MIX } from "./deskModel.js";
import { DEFAULT_ENDS } from "./songEnds.js";
import type { EmbeddedPatch, ProjectFile, ProjectFileV1, ProjectFileV2, ProjectFileV3, ProjectFileV4 } from "./projectSchema.js";
import type { Scene, ScenePhrase, SceneV1 } from "./sceneModel.js";
import type { SynthPart } from "./rollNotes.js";

/** Pad index of the first migrated slice: slices land on Pads 9 to 16. */
export const MIGRATED_FIRST_PAD = 8;

function phraseKey(p: ScenePhrase): string {
  return `${p.kind}\u0000${p.start}\u0000${p.end}`;
}

function engineOf(patchId: string, patches: readonly EmbeddedPatch[]): string | null {
  const f = FACTORY_PRESETS.find((x) => x.id === patchId);
  if (f !== undefined) return f.patch.engine;
  return patches.find((e) => e.id === patchId)?.patch.engine ?? null;
}

function bankFor(phrase: ScenePhrase, id: string, name: string): PadBank {
  const pads: Pad[] = [...emptyBank(id, name).pads];
  sliceSelection(phrase).forEach((s, j) => {
    pads[MIGRATED_FIRST_PAD + j] = {
      slice: { lane: phrase.kind, start: s.start, end: s.end },
      settings: defaultPadSettings(),
      label: PAD_KEYS[j] as string,
    };
  });
  return { id, name, pads };
}

export function migrateV1(p: ProjectFileV1): ProjectFileV2 {
  const order: string[] = [];
  const phrases = new Map<string, ScenePhrase>();
  for (const s of p.scenes) {
    if (s === null || s.phrase === null) continue;
    const k = phraseKey(s.phrase);
    if (!phrases.has(k)) {
      phrases.set(k, s.phrase);
      order.push(k);
    }
  }
  const bankId = new Map<string, string>();
  const banks: PadBank[] = order.map((k, i) => {
    const id = `b${i + 1}`;
    bankId.set(k, id);
    return bankFor(phrases.get(k) as ScenePhrase, id, `Bank ${bankLetter(i)}`);
  });
  if (banks.length === 0) banks.push(emptyBank("b1", "Bank A"));
  const first = (banks[0] as PadBank).id;

  const part = (pt: SynthPart): SynthPart => {
    const copy: SynthPart = { ...pt, notes: pt.notes.map((n) => ({ ...n })) };
    if (engineOf(pt.patchId, p.patches) === "upright-bass") return { ...copy, followChords: true };
    return copy;
  };

  const scenes: (Scene | null)[] = p.scenes.map((s: SceneV1 | null) => {
    if (s === null) return null;
    // A Scene with no phrase played nothing from its cells (R6.5): they point at the first bank's
    // Pads 1 to 8, which a migrated bank always leaves empty.
    const own = s.phrase === null ? undefined : bankId.get(phraseKey(s.phrase));
    const bank = own ?? first;
    const base = own === undefined ? 0 : MIGRATED_FIRST_PAD;
    const padSteps: (PadRef | null)[] = s.padSteps.map((c) => (c === null ? null : { bank, pad: base + c - 1 }));
    return { ...s, padSteps, parts: s.parts.map(part) };
  });

  return {
    format: p.format,
    schemaVersion: 2,
    recordId: p.recordId,
    tempo: p.tempo,
    banks,
    scenes,
    song: p.song,
    patches: p.patches,
  };
}

/** Schema version 2 to 3 (guest-spirits R10.1): an empty guest list, every other field as it was. */
export function migrateV2(p: ProjectFileV2): ProjectFileV3 {
  return { ...p, schemaVersion: 3, guests: [] };
}

/** Schema version 3 to 4 (mixing-desk R9.7): the Default_Mix, every other field as it was. */
export function migrateV3(p: ProjectFileV3): ProjectFileV4 {
  return { ...p, schemaVersion: 4, mix: DEFAULT_MIX };
}

/** Schema version 4 to 5 (song-endings R12.3): no Intro and no Ending, every other field as it was. */
export function migrateV4(p: ProjectFileV4): ProjectFile {
  return { ...p, schemaVersion: 5, intro: DEFAULT_ENDS.intro, ending: DEFAULT_ENDS.ending };
}

/** Version 5 returns the same Project; versions 4, 3, 2 and 1 migrate in turn. */
export function migrateProject(p: ProjectFileV1 | ProjectFileV2 | ProjectFileV3 | ProjectFileV4 | ProjectFile): ProjectFile {
  if (p.schemaVersion === 1) return migrateV4(migrateV3(migrateV2(migrateV1(p))));
  if (p.schemaVersion === 2) return migrateV4(migrateV3(migrateV2(p)));
  if (p.schemaVersion === 3) return migrateV4(migrateV3(p));
  if (p.schemaVersion === 4) return migrateV4(p);
  return p;
}
