// Shared fast-check generators for the mixing-desk spec (task 2.2).
// In-range generators produce only values inside the ranges of Requirements 2, 3 and 9.
// `damagedValue` is the separate generator of out-of-range and damaged values (P107).
// No generator here holds a slur or offensive string.
import fc from "fast-check";
import {
  DEFAULT_MIX,
  MAX_MIX_STRIPS,
  isDefaultStrip,
  type DeskMix,
  type DeskStripEntry,
  type MixTrackId,
  type RoomChoice,
} from "../../src/app/audio/deskModel.js";
import type { ProjectFile, ProjectFileV1, ProjectFileV2, ProjectFileV3, ProjectFileV4 } from "../../src/app/audio/projectSchema.js";
import { guestProject, projectFile, projectFileV1, projectFileV2 } from "./generators.js";

export const ROOM_CHOICES: readonly RoomChoice[] = ["off", "parlour", "dance-hall", "picture-palace"];

/** A Level on one of the 134 stops: -Infinity, or -60 to 6 in steps of 0.5 dB. */
export const level = (): fc.Arbitrary<number> =>
  fc.oneof(
    { weight: 1, arbitrary: fc.constant(Number.NEGATIVE_INFINITY) },
    { weight: 9, arbitrary: fc.integer({ min: -120, max: 12 }).map((k) => k / 2 + 0) },
  );

/** A finite Level stop only (no minus infinity). */
export const finiteLevel = (): fc.Arbitrary<number> => fc.integer({ min: -120, max: 12 }).map((k) => k / 2 + 0);

/** A Pan: a whole number, -100 to 100. */
export const pan = (): fc.Arbitrary<number> => fc.integer({ min: -100, max: 100 });

/** A Room_Send: a whole percent, 0 to 100. */
export const roomSend = (): fc.Arbitrary<number> => fc.integer({ min: 0, max: 100 });

/** A Room_Choice. */
export const room = (): fc.Arbitrary<RoomChoice> => fc.constantFrom(...ROOM_CHOICES);

const idPart = fc.stringMatching(/^[a-z0-9-]{1,12}$/);

/** A MixTrackId of any of the six kinds. */
export const mixTrackId = (): fc.Arbitrary<MixTrackId> =>
  fc.oneof(
    fc.constant<MixTrackId>("original"),
    fc.constant<MixTrackId>("drums"),
    idPart.map((s): MixTrackId => `lane:${s}`),
    idPart.map((s): MixTrackId => `bank:${s}`),
    fc.integer({ min: 0, max: 15 }).map((n): MixTrackId => `part:${n}`),
    idPart.map((s): MixTrackId => `guest:${s}`),
  );

/** Any strip with in-range, on-step values (the default strip included). */
const anyStrip = fc.record({ level: level(), pan: pan(), send: roomSend(), mute: fc.boolean(), solo: fc.boolean() });

/** One strip entry that differs from the default strip. */
export const deskStripEntry = (): fc.Arbitrary<DeskStripEntry> =>
  fc
    .tuple(mixTrackId(), anyStrip)
    .filter(([, s]) => !isDefaultStrip(s))
    .map(([id, s]) => ({ id, ...s }));

const byId = (a: DeskStripEntry, b: DeskStripEntry): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * A DeskMix in canonical form: non-default strips only, unique ids, sorted by id,
 * all values in range and on their step. At most `maxStrips` strips (default 12, never above 64).
 */
export const deskMix = (maxStrips: number = 12): fc.Arbitrary<DeskMix> =>
  fc
    .record({
      strips: fc.uniqueArray(deskStripEntry(), {
        maxLength: Math.min(maxStrips, MAX_MIX_STRIPS),
        selector: (e) => e.id,
      }),
      master: level(),
      room: room(),
    })
    .map(({ strips, master, room: r }) => ({ strips: [...strips].sort(byId), master, room: r }));

/** A DeskMix that differs from the default mix in at least one value. */
export const nonDefaultDeskMix = (maxStrips: number = 12): fc.Arbitrary<DeskMix> =>
  deskMix(maxStrips).filter((m) => m.strips.length > 0 || m.master !== 0 || m.room !== "off");

// ---------------------------------------------------------------------------
// Projects, versions 1 to 4
// ---------------------------------------------------------------------------

/** Version 1 Project (song-builder generator, re-exported so P107 imports from one file). */
export const projectV1 = (): fc.Arbitrary<ProjectFileV1> => projectFileV1();

/** Version 2 Project. */
export const projectV2 = (): fc.Arbitrary<ProjectFileV2> => projectFileV2();

/** Version 3 Project (built from the current `projectFile()`; the mix, the intro and the ending are dropped). */
export const projectV3 = (): fc.Arbitrary<ProjectFileV3> =>
  projectFile().map(({ mix: _m, intro: _i, ending: _e, schemaVersion: _v, ...rest }) => ({ ...rest, schemaVersion: 3 as const }));

/**
 * A DeskMix for exactly the given Tracks, in canonical form: strips only for ids in `ids`,
 * none equal to the default strip, unique, sorted by id, values on their step.
 */
export const deskMixFor = (ids: readonly MixTrackId[]): fc.Arbitrary<DeskMix> =>
  fc
    .record({
      strips: ids.length === 0
        ? fc.constant<DeskStripEntry[]>([])
        : fc.uniqueArray(
            fc
              .tuple(fc.constantFrom(...ids), anyStrip)
              .filter(([, s]) => !isDefaultStrip(s))
              .map(([id, s]): DeskStripEntry => ({ id, ...s })),
            { maxLength: Math.min(12, ids.length, MAX_MIX_STRIPS), selector: (e) => e.id },
          ),
      master: level(),
      room: room(),
    })
    .map(({ strips, master, room: r }) => ({ strips: [...strips].sort(byId), master, room: r }));

/**
 * A valid canonical version 5 Project (any Intro and Ending). Its mix is built from the Project's own Tracks: the
 * original, the drums, a few lanes, the Project's banks, Pads 0 to 3 and the guests its Pads
 * borrow from. Key order is the order the parser builds.
 */
export const projectV5 = (): fc.Arbitrary<ProjectFile> =>
  fc.tuple(guestProject(), fc.uniqueArray(idPart, { maxLength: 4 })).chain(([p, lanes]) => {
    const ids: MixTrackId[] = [
      "original",
      "drums",
      ...lanes.map((l): MixTrackId => `lane:${l}`),
      ...p.banks.map((b): MixTrackId => `bank:${b.id}`),
      ...([0, 1, 2, 3] as const).map((n): MixTrackId => `part:${n}`),
      ...p.guests.map((g): MixTrackId => `guest:${g.id}`),
    ];
    return deskMixFor(ids).map(
      (mix): ProjectFile => ({
        format: p.format,
        schemaVersion: 5,
        recordId: p.recordId,
        tempo: p.tempo,
        banks: p.banks,
        scenes: p.scenes,
        song: p.song,
        patches: p.patches,
        guests: p.guests,
        mix,
        intro: p.intro,
        ending: p.ending,
      }),
    );
  });
/** A version 4 Project, as an older file holds it: the version 5 one without the intro and the ending. */
export const projectV4 = (): fc.Arbitrary<ProjectFileV4> =>
  projectV5().map(({ intro: _i, ending: _e, schemaVersion: _v, ...rest }) => ({ ...rest, schemaVersion: 4 as const }));
/** A version 5 Project that holds the default mix. */
export const projectV5Default = (): fc.Arbitrary<ProjectFile> => projectFile().map((p) => ({ ...p, mix: DEFAULT_MIX }));

// ---------------------------------------------------------------------------
// Out-of-range and damaged values (P107)
// ---------------------------------------------------------------------------

/** Numbers outside a range, non-finite numbers, off-step numbers and -0. */
export const damagedNumber = (): fc.Arbitrary<number> =>
  fc.oneof(
    fc.constantFrom(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -0,
      -60.25,
      -60.5,
      -61,
      6.25,
      6.5,
      7,
      -101,
      101,
      1e308,
      -1e308,
      Number.MAX_SAFE_INTEGER,
      Number.MIN_VALUE,
    ),
    fc.double({ min: -1e6, max: 1e6 }),
    fc.integer(),
  );

/** Anything at all that is not the right type of value: wrong types, null, nested junk. */
export const damagedValue = (): fc.Arbitrary<unknown> =>
  fc.oneof(
    damagedNumber(),
    fc.constantFrom(null, undefined, true, false, "", "-inf", "NaN", "Infinity", "off", "0", "parlour "),
    fc.string({ maxLength: 40 }),
    fc.array(fc.anything(), { maxLength: 4 }),
    fc.anything(),
  );

const damagedStripEntry = fc.record(
  {
    id: damagedValue(),
    level: damagedValue(),
    pan: damagedValue(),
    send: damagedValue(),
    mute: damagedValue(),
    solo: damagedValue(),
  },
  { requiredKeys: [] },
);

/** A mix object with damaged parts: out-of-range, off-step, duplicated, unsorted or missing fields. */
export const damagedMix = (): fc.Arbitrary<unknown> =>
  fc.oneof(
    damagedValue(),
    fc.record(
      {
        strips: fc.oneof(fc.array(damagedStripEntry, { maxLength: MAX_MIX_STRIPS + 8 }), damagedValue()),
        master: damagedValue(),
        room: damagedValue(),
      },
      { requiredKeys: [] },
    ),
  );

/** A Project-shaped object whose `mix` and `schemaVersion` may be damaged. */
export const damagedProject = (): fc.Arbitrary<unknown> =>
  fc.oneof(
    damagedValue(),
    fc.tuple(projectV5(), damagedMix(), fc.boolean()).map(([p, mix, keepVersion]) => ({
      ...p,
      ...(keepVersion ? {} : { schemaVersion: 4 }),
      mix,
    })),
  );
