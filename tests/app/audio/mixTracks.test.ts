// mixing-desk R1.3, R1.6, R14.10: which strip each Track and sound belongs to.
import { describe, expect, it } from "vitest";
import type { ScheduledEvent } from "../../../src/app/audio/bounceSchedule.js";
import { deskStripsOf, soundingStrips, stripNeverPlays, stripOfEvent } from "../../../src/app/audio/mixTracks.js";
import { defaultPadSettings, emptyBank } from "../../../src/app/audio/padBank.js";
import type { FilledPad, PadBank } from "../../../src/app/audio/padBank.js";
import { emptyScene } from "../../../src/app/audio/sceneModel.js";
import type { Scene } from "../../../src/app/audio/sceneModel.js";
import { setTrackMute, tracksOf } from "../../../src/app/audio/trackPlan.js";
import type { ProgramContext } from "../../../src/app/audio/trackPlan.js";

const pad = (lane: string, record?: string): FilledPad => ({
  slice: { lane, start: 0, end: 1, ...(record === undefined ? {} : { record }) },
  settings: defaultPadSettings(),
  label: "pad",
});
const bankWith = (id: string, name: string, pads: FilledPad[]): PadBank => {
  const b = emptyBank(id, name);
  return { ...b, pads: b.pads.map((_, i) => pads[i] ?? null) };
};

// b1: host voice (0), original (1). b2: nothing. b3: only borrowed record "rec" (0).
const banks: PadBank[] = [
  bankWith("b1", "Voice phrases", [pad("voice"), pad("original")]),
  emptyBank("b2", "Band hits"),
  bankWith("b3", "Borrowed", [pad("voice", "rec")]),
];

const padScene = (name: string, bank: string): Scene => ({
  ...emptyScene(name),
  lanes: { voice: { mute: false, solo: false, locked: false }, band: { mute: true, solo: false, locked: false } },
  pattern: emptyScene("x").pattern.map((row, i) => row.map((_, s) => i === 0 && s === 0)),
  padSteps: emptyScene("x").padSteps.map((_, i) => (i === 0 ? { bank, pad: 0 } : null)),
});
const ctx: ProgramContext = {
  scenes: [padScene("A", "b1"), padScene("B", "b3"), null, null, null, null, null, null],
  banks,
  lanes: [
    { kind: "voice", label: "voice", greyed: false },
    { kind: "band", label: "band", greyed: false },
    { kind: "instrument-tuba", label: "tuba", greyed: true },
  ],
  hasOriginal: true,
};

const padHit = (bankId: string, padIndex: number): ScheduledEvent => ({ atSeconds: 0, kind: "pad", bankId, padIndex });
const drum: ScheduledEvent = { atSeconds: 0, kind: "drum", voice: "kick" } as ScheduledEvent;
const synth: ScheduledEvent = { atSeconds: 0, kind: "synth", partIndex: 2, pitch: 60, velocity: 90, durationSeconds: 1 };

describe("deskStripsOf", () => {
  it("lists the Program rows in order, then one strip per guest, with none for transitions", () => {
    const rows = tracksOf(ctx);
    const ids = deskStripsOf(rows, [{ id: "g1" }, { id: "g2" }]);
    expect(ids).toEqual([...rows.map((r) => r.id), "guest:g1", "guest:g2"]);
    expect(ids.length).toBe(rows.length + 2);
    expect(ids.some((i) => i.includes("transitions"))).toBe(false);
  });
  it("keeps a greyed Lane, and keeps a repeated id once", () => {
    expect(deskStripsOf(tracksOf(ctx), [])).toContain("lane:instrument-tuba");
    expect(deskStripsOf([{ id: "drums" }, { id: "drums" }], [{ id: "g" }, { id: "g" }])).toEqual(["drums", "guest:g"]);
  });
  it("is empty for no rows and no guests", () => {
    expect(deskStripsOf([], [])).toEqual([]);
  });
});

describe("stripOfEvent", () => {
  it("routes drums, synth notes, host pad hits and borrowed pad hits", () => {
    expect(stripOfEvent(drum, banks)).toBe("drums");
    expect(stripOfEvent(synth, banks)).toBe("part:2");
    expect(stripOfEvent(padHit("b1", 0), banks)).toBe("bank:b1");
    expect(stripOfEvent(padHit("b3", 0), banks)).toBe("guest:rec");
  });
  it("gives null for an empty Pad, a missing Pad and a missing bank", () => {
    expect(stripOfEvent(padHit("b1", 5), banks)).toBeNull();
    expect(stripOfEvent(padHit("b1", 99), banks)).toBeNull();
    expect(stripOfEvent(padHit("nope", 0), banks)).toBeNull();
  });
});

describe("soundingStrips", () => {
  const none = new Set<string>();
  it("holds the Lanes and each event's strip", () => {
    const got = soundingStrips([drum, synth, padHit("b1", 0), padHit("b3", 0)], ["voice", "original"], banks, none);
    expect([...got].sort()).toEqual(["bank:b1", "drums", "guest:rec", "lane:voice", "original", "part:2"]);
  });
  it("leaves out a pad hit whose slice is the original", () => {
    expect(soundingStrips([padHit("b1", 1)], [], banks, none).size).toBe(0);
  });
  it("leaves out unresolved Pads", () => {
    expect(soundingStrips([padHit("b1", 5), padHit("nope", 0)], [], banks, none).size).toBe(0);
  });
  it("leaves out the hits of an unavailable guest, but not other guests", () => {
    expect(soundingStrips([padHit("b3", 0)], [], banks, new Set(["rec"])).size).toBe(0);
    expect([...soundingStrips([padHit("b3", 0)], [], banks, new Set(["other"]))]).toEqual(["guest:rec"]);
  });
  it("limits to one Bounce_Track: a bank file includes the guest strips its Pads borrow from", () => {
    const events = [drum, synth, padHit("b1", 0), padHit("b3", 0)];
    expect([...soundingStrips(events, ["voice"], banks, none, "bank:b3")]).toEqual(["guest:rec"]);
    expect([...soundingStrips(events, ["voice"], banks, none, "bank:b1")]).toEqual(["bank:b1"]);
    expect([...soundingStrips(events, ["voice"], banks, none, "drums")]).toEqual(["drums"]);
    expect([...soundingStrips(events, ["voice"], banks, none, "lane:voice")]).toEqual(["lane:voice"]);
    expect(soundingStrips(events, ["voice"], banks, none, "transitions").size).toBe(0);
  });
});

describe("stripNeverPlays", () => {
  const song = [{ sceneIndex: 0, bars: 4 }];
  const hostHit = padHit("b1", 0);
  const guestHit = padHit("b3", 0);

  it("is false for a host Track the Scene plays, true for one no Section turns on", () => {
    expect(stripNeverPlays(song, ctx, [], "drums")).toBe(false);
    expect(stripNeverPlays(song, ctx, [], "lane:voice")).toBe(false);
    expect(stripNeverPlays(song, ctx, [], "original")).toBe(true);
    expect(stripNeverPlays(song, ctx, [], "lane:band")).toBe(true);
    expect(stripNeverPlays(song, ctx, [], "part:0")).toBe(true);
  });
  it("is true when every Section mutes the Track or points at an empty Scene", () => {
    expect(stripNeverPlays(setTrackMute(song, 0, "drums", true), ctx, [], "drums")).toBe(true);
    expect(stripNeverPlays([{ sceneIndex: 4, bars: 4 }], ctx, [], "drums")).toBe(true);
    expect(stripNeverPlays([], ctx, [], "drums")).toBe(true);
    expect(stripNeverPlays([...song, { sceneIndex: 4, bars: 1 }], ctx, [], "drums")).toBe(false);
  });
  it("needs a bank to have a pad hit of its own", () => {
    expect(stripNeverPlays(song, ctx, [hostHit], "bank:b1")).toBe(false);
    expect(stripNeverPlays(song, ctx, [], "bank:b1")).toBe(true);
    expect(stripNeverPlays(song, ctx, [], "bank:b2")).toBe(true);
  });
  it("counts a pad hit of the original as no hit for its bank", () => {
    expect(stripNeverPlays(song, ctx, [padHit("b1", 1)], "bank:b1")).toBe(true);
  });
  it("treats a guest-only bank as never playing, while the guest strip plays", () => {
    const song2 = [{ sceneIndex: 1, bars: 4 }];
    expect(stripNeverPlays(song2, ctx, [guestHit], "bank:b3")).toBe(true);
    expect(stripNeverPlays(song2, ctx, [guestHit], "guest:rec")).toBe(false);
  });
  it("is true for a guest with no hit", () => {
    expect(stripNeverPlays(song, ctx, [hostHit], "guest:rec")).toBe(true);
    expect(stripNeverPlays(song, ctx, [], "guest:never-added")).toBe(true);
  });
  it("makes an unavailable guest never play, and leaves others alone", () => {
    const song2 = [{ sceneIndex: 1, bars: 4 }];
    expect(stripNeverPlays(song2, ctx, [guestHit], "guest:rec", new Set(["rec"]))).toBe(true);
    expect(stripNeverPlays(song2, ctx, [guestHit], "guest:rec", new Set(["other"]))).toBe(false);
    expect(stripNeverPlays(song2, ctx, [guestHit], "guest:rec", new Set())).toBe(false);
    expect(stripNeverPlays(song, ctx, [], "drums", new Set(["rec"]))).toBe(false);
  });
});
