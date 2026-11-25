import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, withStrip } from "../../../src/app/audio/deskModel";
import type { DeskMix, MixTrackId } from "../../../src/app/audio/deskModel";
import { levelToGain } from "../../../src/app/audio/level";
import { needsDesk, outputPlan, resolveMix, stripNodePlan } from "../../../src/app/audio/mixParams";
import type { StripParams } from "../../../src/app/audio/mixParams";
import { roomTailSeconds } from "../../../src/app/audio/roomImpulse";

const IDS: MixTrackId[] = ["original", "drums", "lane:voice"];
const all = new Set<MixTrackId>(IDS);

function at<T>(xs: readonly T[], i: number): T {
  const x = xs[i];
  if (x === undefined) throw new Error(`no item at ${i}`);
  return x;
}

function byId(strips: readonly StripParams[]): (id: string) => StripParams {
  return (id) => at(strips.filter((s) => s.id === id), 0);
}

function mixOf(room: DeskMix["room"], ...patches: [MixTrackId, Parameters<typeof withStrip>[2]][]): DeskMix {
  let m: DeskMix = { ...DEFAULT_MIX, room };
  for (const [id, p] of patches) m = withStrip(m, id, p);
  return m;
}

describe("mixParams: Default_Mix", () => {
  it("gives only neutral strips and needsDesk is false", () => {
    const p = resolveMix(DEFAULT_MIX, IDS);
    expect(p.strips.map((s) => s.id)).toEqual(IDS);
    expect(p.strips.every((s) => s.neutral && s.silent === null)).toBe(true);
    expect(p.master).toBe(1);
    expect(p.anySolo).toBe(false);
    expect(needsDesk(p, all)).toBe(false);
    for (const s of p.strips) {
      expect(stripNodePlan(s)).toEqual({ level: null, pan: null, send: null });
    }
    expect(outputPlan(p, all)).toEqual({ channels: 1, cause: null, tailSeconds: 0 });
  });

  it("needsDesk is true when the master is not 0 dB", () => {
    const p = resolveMix({ ...DEFAULT_MIX, master: -6 }, IDS);
    expect(needsDesk(p, all)).toBe(true);
  });
});

describe("mixParams: solo and silence", () => {
  it("silences every strip that is not soloed", () => {
    const p = resolveMix(mixOf("off", ["drums", { solo: true }]), IDS);
    expect(p.anySolo).toBe(true);
    const by = byId(p.strips);
    expect(by("drums").silent).toBeNull();
    expect(by("original").silent).toBe("solo-elsewhere");
    expect(by("original").gain).toBe(0);
    expect(by("lane:voice").silent).toBe("solo-elsewhere");
    expect(by("original").neutral).toBe(false);
  });

  it("anySolo counts only strips in ids", () => {
    const p = resolveMix(mixOf("off", ["guest:x", { solo: true }]), IDS);
    expect(p.anySolo).toBe(false);
    expect(p.strips.every((s) => s.silent === null)).toBe(true);
  });

  it("mute wins over level-off, which wins over solo-elsewhere", () => {
    const m = mixOf(
      "off",
      ["original", { mute: true, level: Number.NEGATIVE_INFINITY, solo: true }],
      ["drums", { level: Number.NEGATIVE_INFINITY }],
      ["lane:voice", { solo: true }],
    );
    const by = byId(resolveMix(m, IDS).strips);
    expect(by("original").silent).toBe("muted");
    expect(by("drums").silent).toBe("level-off");
    expect(by("lane:voice").silent).toBeNull();
    const m2 = mixOf(
      "off",
      ["original", { mute: true }],
      ["drums", { level: Number.NEGATIVE_INFINITY }],
      ["lane:voice", { solo: true }],
    );
    // a muted soloed strip still counts as solo for the others
    const by2 = byId(resolveMix(m2, IDS).strips);
    expect(by2("original").silent).toBe("muted");
    expect(by2("drums").silent).toBe("level-off");
  });

  it("a level-off strip that is not soloed reads level-off, not solo-elsewhere", () => {
    const m = mixOf("off", ["drums", { level: Number.NEGATIVE_INFINITY }], ["original", { solo: true }]);
    const by = byId(resolveMix(m, IDS).strips);
    expect(by("drums").silent).toBe("level-off");
  });

  it("computes gain from Level", () => {
    const s = resolveMix(mixOf("off", ["drums", { level: -6 }]), ["drums"]).strips.at(0)!;
    expect(s.gain).toBeCloseTo(levelToGain(-6), 12);
    expect(stripNodePlan(s).level).toBe(s.gain);
  });
});

describe("mixParams: Room and send", () => {
  it("Room off gives send 0 even with a Room_Send", () => {
    const s = resolveMix(mixOf("off", ["drums", { send: 80 }]), ["drums"]).strips.at(0)!;
    expect(s.send).toBe(0);
    expect(s.neutral).toBe(true);
  });

  it("a Room on turns the percent into a 0..1 send", () => {
    const s = resolveMix(mixOf("parlour", ["drums", { send: 50 }]), ["drums"]).strips.at(0)!;
    expect(s.send).toBe(0.5);
    expect(s.neutral).toBe(false);
    expect(stripNodePlan(s).send).toBe(0.5);
  });

  it("a silent strip has send 0", () => {
    const s = resolveMix(mixOf("parlour", ["drums", { send: 50, mute: true }]), ["drums"]).strips.at(0)!;
    expect(s.send).toBe(0);
  });
});

describe("mixParams: outputPlan", () => {
  it("cause is pan when only a sounding strip is panned", () => {
    const p = resolveMix(mixOf("off", ["drums", { pan: -40 }]), IDS);
    const plan = outputPlan(p, all);
    expect(plan).toEqual({ channels: 2, cause: "pan", tailSeconds: 0 });
    expect(stripNodePlan(p.strips.at(1)!).pan).not.toBeNull();
  });

  it("cause is room when an audible send meets a Room", () => {
    const p = resolveMix(mixOf("dance-hall", ["drums", { send: 20 }]), IDS);
    expect(outputPlan(p, all)).toEqual({
      channels: 2,
      cause: "room",
      tailSeconds: roomTailSeconds("dance-hall"),
    });
    expect(roomTailSeconds("dance-hall")).toBeGreaterThan(0);
  });

  it("cause is pan-and-room when both apply", () => {
    const p = resolveMix(mixOf("picture-palace", ["drums", { pan: 30, send: 10 }]), IDS);
    const plan = outputPlan(p, all);
    expect(plan.cause).toBe("pan-and-room");
    expect(plan.channels).toBe(2);
    expect(plan.tailSeconds).toBe(roomTailSeconds("picture-palace"));
  });

  it("tail is 0 for a Room with no audible send", () => {
    const none = resolveMix(mixOf("parlour"), IDS);
    expect(outputPlan(none, all)).toEqual({ channels: 1, cause: null, tailSeconds: 0 });
    const muted = resolveMix(mixOf("parlour", ["drums", { send: 90, mute: true }]), IDS);
    expect(outputPlan(muted, all).tailSeconds).toBe(0);
    expect(outputPlan(muted, all).cause).toBeNull();
  });

  it("ignores strips that are not sounding", () => {
    const p = resolveMix(mixOf("parlour", ["drums", { pan: 50, send: 50 }]), IDS);
    const plan = outputPlan(p, new Set<MixTrackId>(["original"]));
    expect(plan).toEqual({ channels: 1, cause: null, tailSeconds: 0 });
    expect(needsDesk(p, new Set<MixTrackId>(["original"]))).toBe(false);
    expect(needsDesk(p, all)).toBe(true);
  });

  it("a muted panned strip does not make the output stereo", () => {
    const p = resolveMix(mixOf("off", ["drums", { pan: 50, mute: true }]), IDS);
    expect(outputPlan(p, all).channels).toBe(1);
  });
});

describe("mixParams: a missing strip", () => {
  it("resolves as the default strip", () => {
    const p = resolveMix(DEFAULT_MIX, ["guest:absent"]);
    expect(p.strips).toHaveLength(1);
    expect(p.strips.at(0)!).toEqual({
      id: "guest:absent",
      silent: null,
      gain: 1,
      panLeft: 1,
      panRight: 1,
      send: 0,
      neutral: true,
    });
  });

  it("a stored strip outside ids is ignored", () => {
    const p = resolveMix(mixOf("off", ["drums", { mute: true }]), ["original"]);
    expect(p.strips.map((s) => s.id)).toEqual(["original"]);
    expect(p.strips.at(0)!.silent).toBeNull();
  });
});
