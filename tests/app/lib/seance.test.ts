import { describe, expect, it } from "vitest";
import type { StemInfo } from "../../../src/app/api/index.js";
import { EMPTY_MIX, PREVIEW_RIBBONS, effectiveMix, isAudible, ribbonsOf, toggleMute, toggleSolo, tracksOf } from "../../../src/app/lib/seance.js";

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