// Shared builders for the starter-song tests (song-sharing tasks 2.3 and 4.5): the songs "Summon a starter" and
// "Write another take" make. Used by the node test and the workerd test; not a test file itself.
import { buildStarter } from "../../../src/app/audio/starter";
import type { StarterInput } from "../../../src/app/audio/starter";
import { parseRecordKey } from "../../../src/app/audio/recordKey";
import { initialProject, embedUsed } from "../../../src/app/lib/projectState";
import type { ProjectFile } from "../../../src/app/audio/projectSchema";
import { FACTORY_PRESETS } from "../../../src/app/audio/factoryPresets";
import { defaultPadSettings } from "../../../src/app/audio/padBank";
import type { PadBank } from "../../../src/app/audio/padBank";
import type { LibraryEntry } from "../../../src/app/audio/patchLibrary";
export const RECORDS: readonly { id: string; input: StarterInput }[] = [
  {
    id: "columbia-14093-d-down-home-blues",
    input: {
      recordKey: parseRecordKey("C minor -18c"),
      tempo: 96,
      phrase: { start: 4.5, end: 7.25 },
      stems: [
        { kind: "voice", greyed: false },
        { kind: "band", greyed: false },
        { kind: "instrument-cornet", greyed: false },
        { kind: "instrument-bass-saxophone", greyed: false },
        { kind: "instrument-tuba", greyed: true },
        { kind: "original", greyed: false },
      ],
      recordStyle: "blues",
    },
  },
  {
    id: "victor-19626-a-dance-band-foxtrot",
    input: {
      recordKey: null,
      tempo: 120,
      phrase: null,
      stems: [
        { kind: "band", greyed: false },
        { kind: "original", greyed: false },
      ],
      recordStyle: "dance-band",
    },
  },
  {
    id: "okeh-40000-b-only-the-original",
    input: { recordKey: parseRecordKey("D major 0c"), tempo: 80, phrase: { start: 1, end: 3 }, stems: [{ kind: "original", greyed: false }] },
  },
];

export const GUEST_ID = "gennett-3000-a-guest-record";

function userLibrary(): LibraryEntry[] {
  const base = FACTORY_PRESETS.find((f) => f.id === "upright-bass-cellar-floor");
  if (base === undefined) throw new Error("missing preset");
  return [{ id: "user-1", patch: { ...structuredClone(base.patch), name: "My own bass" }, factory: false }];
}

/** The song the table writes for a Take: starterFile's shape. */
export function build(recordId: string, input: StarterInput, take: number, opts: { userPatch: boolean; guest: boolean }, guestId: string = GUEST_ID): ProjectFile {
  const starter = buildStarter({ ...input, take });
  const base = initialProject(recordId, input.tempo);
  const slots = [...base.scenes];
  starter.scenes.forEach((scene, i) => {
    slots[i] = scene;
  });
  let banks: PadBank[] = [...starter.banks];
  let guests: ProjectFile["guests"] = [];
  if (opts.guest) {
    const first = banks[0] as PadBank;
    const pads = [...first.pads];
    pads[15] = {
      slice: { lane: "voice", start: 0, end: 2, record: guestId },
      settings: defaultPadSettings(),
      label: "Guest voice",
    };
    banks = [{ ...first, pads }, ...banks.slice(1)];
    guests = [{ id: guestId, title: "Typed guest title", artist: "Typed guest artist", stems: ["voice"] }];
  }
  if (opts.userPatch) {
    // The patch id a user-saved Patch gets (nextUserId's output), used by every bass part.
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (s === null || s === undefined) continue;
      slots[i] = { ...s, parts: s.parts.map((p, n) => (n === 0 ? { ...p, patchId: "user-1" } : p)) };
    }
  }
  const file: ProjectFile = { ...base, tempo: starter.tempo, mix: starter.mix, scenes: slots, song: [...starter.song], banks, guests };
  return embedUsed(file, opts.userPatch ? userLibrary() : []);
}

/** Every Identifier_Field in reading order, so two Projects can be compared field by field. */
export function identifiers(p: ProjectFile): string[] {
  const out: string[] = [];
  for (const e of p.patches) out.push(`patch:${e.id}`);
  p.scenes.forEach((s, i) => {
    if (s === null) return;
    for (const k of Object.keys(s.lanes)) out.push(`lane:${i}:${k}`);
    if (s.phrase !== null) out.push(`phrase:${i}:${s.phrase.kind}`);
    for (const part of s.parts) out.push(`part:${i}:${part.patchId}`);
  });
  p.banks.forEach((b, i) => b.pads.forEach((pad, n) => pad !== null && out.push(`slice:${i}:${n}:${pad.slice.lane}:${pad.slice.record ?? ""}`)));
  return out;
}

/** The Project with every Free_Text_Field blanked, so equality means "only free text changed". */
export function withoutFreeText(p: ProjectFile): unknown {
  return {
    ...p,
    patches: p.patches.map((e) => ({ ...e, patch: { ...e.patch, name: "" } })),
    scenes: p.scenes.map((s) => (s === null ? null : { ...s, name: "" })),
    banks: p.banks.map((b) => ({ ...b, name: "", pads: b.pads.map((pad) => (pad === null ? null : { ...pad, label: "" })) })),
    guests: p.guests.map((g) => ({ ...g, title: "", artist: "" })),
  };
}

