import { describe, expect, it } from "vitest";
import type { StemInfo } from "../../../src/app/api/index.js";
import { EMPTY_MIX, INITIAL_MIX, PREVIEW_RIBBONS, effectiveMix, isAudible, lanesOf, ribbonsOf, toggleMute, toggleSolo, tracksOf } from "../../../src/app/lib/seance.js";

const stem = (kind: string, format = "mp3"): StemInfo => ({ kind, format, bytes: 1, url: `/audio/x/${kind}` });

describe("ribbonsOf", () => {
  it("raises nothing for a record with no stems", () => {
    expect(ribbonsOf(undefined)).toEqual([]);
    expect(ribbonsOf([])).toEqual([]);
  });

  it("leaves out the original, clean and dust takes", () => {
    expect(ribbonsOf([stem("original"), stem("clean"), stem("dust")])).toEqual([]);
  });

  it("puts voice first, then band, then instruments in listed order, one ribbon per stem", () => {
    const out = ribbonsOf([stem("instrument-piano"), stem("band"), stem("instrument-banjo"), stem("voice"), stem("voice", "wav"), stem("clean")]);
    expect(out.map((r) => r.label)).toEqual(["voice", "band", "piano", "banjo"]);
  });

  it("names a hyphenated instrument with a space", () => {
    expect(ribbonsOf([stem("instrument-steel-guitar")])[0]?.label).toBe("steel guitar");
  });

  it("ignores an instrument stem with no name", () => {
    expect(ribbonsOf([stem("instrument-")])).toEqual([]);
  });
});

describe("the development preview ribbons", () => {
  it("are voice, band and piano", () => {
    expect(PREVIEW_RIBBONS.map((r) => r.label)).toEqual(["voice", "band", "piano"]);
  });
});

describe("solo and mute", () => {
  it("toggle on and off, each on its own", () => {
    const soloed = toggleSolo(EMPTY_MIX, "voice");
    expect(soloed).toEqual({ solo: ["voice"], mute: [] });
    expect(toggleSolo(soloed, "voice")).toEqual(EMPTY_MIX);
    const muted = toggleMute(EMPTY_MIX, "band");
    expect(muted).toEqual({ solo: [], mute: ["band"] });
    expect(toggleMute(muted, "band")).toEqual(EMPTY_MIX);
  });

  it("do not change the mix they were given", () => {
    toggleSolo(EMPTY_MIX, "voice");
    expect(EMPTY_MIX).toEqual({ solo: [], mute: [] });
  });

  it("hear everything when nothing is soloed or muted", () => {
    expect(isAudible(EMPTY_MIX, "voice")).toBe(true);
  });

  it("silences a muted stem", () => {
    const mix = toggleMute(EMPTY_MIX, "voice");
    expect(isAudible(mix, "voice")).toBe(false);
    expect(isAudible(mix, "band")).toBe(true);
  });

  it("hears only the soloed stems while any is soloed", () => {
    const mix = toggleSolo(EMPTY_MIX, "voice");
    expect(isAudible(mix, "voice")).toBe(true);
    expect(isAudible(mix, "band")).toBe(false);
  });

  it("keeps a stem that is both soloed and muted silent", () => {
    const mix = toggleMute(toggleSolo(EMPTY_MIX, "voice"), "voice");
    expect(isAudible(mix, "voice")).toBe(false);
  });
});

describe("tracksOf", () => {
  it("raises nothing for a record with no stems", () => {
    expect(tracksOf(undefined)).toEqual([]);
    expect(tracksOf([stem("original"), stem("clean")])).toEqual([]);
  });

  it("groups a stem's formats into one Track", () => {
    const out = tracksOf([stem("voice", "mp3"), stem("voice", "wav")]);
    expect(out).toHaveLength(1);
    expect(out[0]?.sources.map((s) => s.format)).toEqual(["mp3", "wav"]);
    expect(out[0]?.sources[0]).toEqual({ format: "mp3", url: "/audio/x/voice", bytes: 1 });
  });

  it("orders voice, band, then instruments as listed", () => {
    const out = tracksOf([stem("instrument-piano"), stem("band"), stem("instrument-banjo"), stem("voice")]);
    expect(out.map((t) => t.label)).toEqual(["voice", "band", "piano", "banjo"]);
  });

  it("carries the first listed tempoBpm of a kind, else null", () => {
    const out = tracksOf([
      { ...stem("voice", "mp3") },
      { ...stem("voice", "wav"), tempoBpm: 96 },
      { ...stem("band"), tempoBpm: 100 },
      { ...stem("band", "wav"), tempoBpm: 110 },
      stem("instrument-piano"),
    ]);
    expect(out.map((t) => t.tempoBpm)).toEqual([96, 100, null]);
  });

  it("leaves out formats other than wav and mp3", () => {
    expect(tracksOf([stem("voice", "ogg")])[0]?.sources).toEqual([]);
  });
});

describe("effectiveMix", () => {
  const mix = { solo: ["voice", "band"], mute: ["piano"] };

  it("returns the mix unchanged when every Track is available", () => {
    expect(effectiveMix(mix, [])).toBe(mix);
  });

  it("drops unavailable kinds from both lists without changing the input", () => {
    expect(effectiveMix(mix, ["voice", "piano"])).toEqual({ solo: ["band"], mute: [] });
    expect(mix).toEqual({ solo: ["voice", "band"], mute: ["piano"] });
  });

  it("stops a soloed unavailable Track from silencing the rest", () => {
    const soloed = toggleSolo(EMPTY_MIX, "voice");
    expect(isAudible(soloed, "band")).toBe(false);
    expect(isAudible(effectiveMix(soloed, ["voice"]), "band")).toBe(true);
  });
});

describe("lanesOf", () => {
  const rec = (stems: StemInfo[] | undefined, withheld?: { kind: string }[]) => ({ id: "rec-1", stems, withheld });
  const kinds = (lanes: ReturnType<typeof lanesOf>) => lanes.map((l) => `${l.type}:${l.kind}`);

  it("gives a record with nothing just the reference lane", () => {
    expect(kinds(lanesOf(rec(undefined)))).toEqual(["reference:original"]);
  });

  it("orders voice, band, instruments, then the reference lane last, with greyed lanes interleaved", () => {
    const lanes = lanesOf(
      rec(
        [stem("instrument-piano"), stem("voice")],
        [{ kind: "band" }, { kind: "instrument-banjo" }, { kind: "instrument-zither" }],
      ),
    );
    expect(kinds(lanes)).toEqual([
      "stem:voice",
      "withheld:band",
      "withheld:instrument-banjo",
      "stem:instrument-piano",
      "withheld:instrument-zither",
      "reference:original",
    ]);
  });

  it("shows only the published lane for a kind that is both published and withheld", () => {
    const lanes = lanesOf(rec([stem("voice")], [{ kind: "voice" }, { kind: "band" }]));
    expect(kinds(lanes)).toEqual(["stem:voice", "withheld:band", "reference:original"]);
  });

  it("makes one lane for a stem offered in two formats", () => {
    const lanes = lanesOf(rec([stem("voice", "mp3"), stem("voice", "wav")]));
    const voice = lanes.filter((l) => l.kind === "voice");
    expect(voice).toHaveLength(1);
    expect(voice[0]?.type === "stem" && voice[0].track.sources.map((s) => s.format)).toEqual(["mp3", "wav"]);
  });

  it("lists a record with only withheld stems as greyed lanes and the reference lane", () => {
    const lanes = lanesOf(rec([], [{ kind: "voice" }, { kind: "band" }]));
    expect(kinds(lanes)).toEqual(["withheld:voice", "withheld:band", "reference:original"]);
  });

  it("lists a withheld kind once and ignores a kind that is not a stem", () => {
    const lanes = lanesOf(rec([], [{ kind: "band" }, { kind: "band" }, { kind: "clean" }]));
    expect(kinds(lanes)).toEqual(["withheld:band", "reference:original"]);
  });

  it("points the reference lane at the original transfer and borrows tempo, beats and loop points", () => {
    const lanes = lanesOf(
      rec([
        stem("voice"),
        { ...stem("band"), tempoBpm: 100, beats: [0.5, 1, 1.5], loopPoints: [{ startSec: 0.5, endSec: 1.5 }] },
      ]),
    );
    const ref = lanes[lanes.length - 1];
    expect(ref?.type).toBe("reference");
    if (ref?.type !== "reference") return;
    expect(ref.track.sources).toEqual([{ format: "mp3", url: "/audio/rec-1/original", bytes: 0 }]);
    expect(ref.track.tempoBpm).toBe(100);
    expect(ref.track.beats).toEqual([0.5, 1, 1.5]);
    expect(ref.track.loopPoints).toEqual([{ startSec: 0.5, endSec: 1.5 }]);
  });

  it("gives the reference lane no tempo, beats or loop points when no stem has them", () => {
    const ref = lanesOf(rec([stem("voice")])).at(-1);
    if (ref?.type !== "reference") throw new Error("no reference lane");
    expect(ref.track.tempoBpm).toBeNull();
    expect("beats" in ref.track).toBe(false);
    expect("loopPoints" in ref.track).toBe(false);
  });

  it("carries beats and loop points on a stem lane from the first format that has them", () => {
    const lanes = lanesOf(rec([stem("voice", "mp3"), { ...stem("voice", "wav"), beats: [0, 1] }]));
    const voice = lanes[0];
    expect(voice?.type === "stem" && voice.track.beats).toEqual([0, 1]);
  });

  it("requests no audio for a greyed lane: only stem and reference lanes carry a track and url", () => {
    const lanes = lanesOf(rec([stem("voice")], [{ kind: "band" }, { kind: "instrument-banjo" }]));
    const withheld = lanes.filter((l) => l.type === "withheld");
    expect(withheld).toHaveLength(2);
    for (const l of withheld) expect(Object.keys(l).sort()).toEqual(["kind", "label", "type"]);
    const urls = lanes.flatMap((l) => (l.type === "withheld" ? [] : l.track.sources.map((s) => s.url)));
    expect(urls).toEqual(["/audio/x/voice", "/audio/rec-1/original"]);
  });
});

describe("the reference lane in solo and mute", () => {
  it("starts muted, so the stems are heard and the original is not", () => {
    expect(isAudible(INITIAL_MIX, "original")).toBe(false);
    expect(isAudible(INITIAL_MIX, "voice")).toBe(true);
  });

  it("is heard alone when soloed, and silences the stems", () => {
    const mix = { solo: ["original"], mute: [] };
    expect(isAudible(mix, "original")).toBe(true);
    expect(isAudible(mix, "voice")).toBe(false);
  });

  it("is silenced by a stem solo", () => {
    expect(isAudible({ solo: ["voice"], mute: [] }, "original")).toBe(false);
  });
});
