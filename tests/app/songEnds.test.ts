// Unit tests for src/app/audio/songEnds.ts (spec: song-endings, task 1.3).
// Worked examples at 120 BPM: one beat is 0.5 s and one Bar is 2 s.
import { describe, expect, it } from "vitest";
import type { SynthPart } from "../../src/app/audio/rollNotes.js";
import {
  DEFAULT_ENDS,
  endsSummary,
  gainAt,
  isConstantGain,
  planEnds,
  ritardandoSeconds,
  validateEnds,
} from "../../src/app/audio/songEnds.js";
import type { Ending, Ends, Intro } from "../../src/app/audio/songEnds.js";
import type { Song } from "../../src/app/audio/songTimeline.js";

const TEMPO = 120;
const BEAT = 0.5;
const BAR = 2;
const FOUR_BARS: Song = [{ sceneIndex: 0, bars: 4 }];
const ONE_BAR: Song = [{ sceneIndex: 0, bars: 1 }];
const C_MAJOR = { tonic: 0, mode: "major", cents: 0 } as const;

function part(pitches: readonly number[]): SynthPart {
  return {
    patchId: "test-patch",
    volume: 80,
    mute: false,
    snapMode: "chromatic",
    bars: 1,
    notes: pitches.map((pitch, i) => ({ pitch, step: i * 4, length: 1, velocity: 90 })),
  };
}

const withEnds = (intro: Intro, ending: Ending): Ends => ({ intro, ending });
const plan = (song: Song, ends: Ends, melody: { part: SynthPart; partIndex: number } | null = null, lastParts: readonly SynthPart[] = []) =>
  planEnds(song, TEMPO, ends, melody, C_MAJOR, lastParts);

describe("Default_Ends", () => {
  it("add nothing: no lead, no tail, identity warp, constant gain, no events", () => {
    const p = plan(FOUR_BARS, DEFAULT_ENDS);
    expect(p.leadTimeSeconds).toBe(0);
    expect(p.tailTimeSeconds).toBe(0);
    expect(p.events).toEqual([]);
    expect(isConstantGain(p.gain)).toBe(true);
    expect(gainAt(p.gain, 3)).toBe(1);
    expect(p.warp(3.7)).toBe(3.7);
    expect(p.unwarp(3.7)).toBe(3.7);
    expect(p.totalSeconds).toBeCloseTo(4 * BAR, 9);
  });
});

describe("Intro kinds", () => {
  it("Count-in, 2 bars, woodblock: 4.0 s of Lead_Time, eight ticks, accent on beats one", () => {
    const p = plan(FOUR_BARS, withEnds({ kind: "count-in", bars: 2, sound: "woodblock" }, { kind: "none" }));
    expect(p.leadTimeSeconds).toBeCloseTo(4, 9);
    expect(p.tailTimeSeconds).toBe(0);
    expect(p.events).toHaveLength(8);
    p.events.forEach((e, i) => {
      expect(e.kind).toBe("count-in-tick");
      expect(e.atSeconds).toBeCloseTo(i * BEAT, 9);
      if (e.kind === "count-in-tick") {
        expect(e.accent).toBe(i % 4 === 0);
        expect(e.sound).toBe("woodblock");
      }
    });
    expect(p.totalSeconds).toBeCloseTo(4 + 4 * BAR, 9);
  });

  it("Pickup, 2 beats: the first two in-key melody pitches, right-aligned, 1.0 s of Lead_Time", () => {
    const melody = { part: part([60, 61, 62, 64]), partIndex: 2 }; // 61 is not in C major
    const p = plan(FOUR_BARS, withEnds({ kind: "pickup", beats: 2 }, { kind: "none" }), melody);
    expect(p.leadTimeSeconds).toBeCloseTo(1, 9);
    const notes = p.events.filter((e) => e.kind === "pickup-note");
    expect(notes.map((e) => (e.kind === "pickup-note" ? e.pitch : -1))).toEqual([60, 62]);
    expect(notes.map((e) => e.atSeconds)).toEqual([0, BEAT]);
    notes.forEach((e) => {
      if (e.kind === "pickup-note") expect(e.partIndex).toBe(2);
    });
  });

  it("Pickup moves a pitch by octaves into the melody range", () => {
    const melody = { part: part([48, 98]), partIndex: 0 };
    const p = plan(FOUR_BARS, withEnds({ kind: "pickup", beats: 2 }, { kind: "none" }), melody);
    const pitches = p.events.map((e) => (e.kind === "pickup-note" ? e.pitch : -1));
    expect(pitches).toEqual([60, 74]);
  });

  it("Fade in, 2 bars: gain is exactly 0 at the start, exactly 1 after two Bars, no Lead_Time", () => {
    const p = plan(FOUR_BARS, withEnds({ kind: "fade-in", bars: 2 }, { kind: "none" }));
    expect(p.leadTimeSeconds).toBe(0);
    expect(gainAt(p.gain, 0)).toBe(0);
    expect(gainAt(p.gain, 2 * BAR)).toBe(1);
    expect(gainAt(p.gain, 3 * BAR)).toBe(1);
    expect(gainAt(p.gain, BAR)).toBeGreaterThan(0);
    expect(gainAt(p.gain, BAR)).toBeLessThan(1);
  });
});

describe("Ending kinds", () => {
  it("Hold, 2 beats: 1.0 s of Tail_Time, the last Chord held on the Synth_Part, a cymbal at the end", () => {
    const lastPart = part([72, 74]);
    const p = plan(FOUR_BARS, withEnds({ kind: "none" }, { kind: "hold", beats: 2, end: "cymbal" }), null, [lastPart]);
    expect(p.tailTimeSeconds).toBeCloseTo(1, 9);
    expect(p.leadTimeSeconds).toBe(0);
    expect(p.totalSeconds).toBeCloseTo(4 * BAR + 1, 9);
    const held = p.events.find((e) => e.kind === "hold-chord");
    expect(held).toBeDefined();
    if (held?.kind === "hold-chord") {
      expect(held.pitches).toEqual([67, 72, 76]); // C major triad, each note nearest the part's median pitch (72)
      expect(held.atSeconds).toBeCloseTo(4 * BAR, 9);
      expect(held.durationSeconds).toBeCloseTo(1, 9);
      expect(held.partIndex).toBe(0);
    }
    const end = p.events.find((e) => e.kind === "hold-end");
    expect(end).toMatchObject({ end: "cymbal", pitches: [] });
    expect(end?.atSeconds).toBeCloseTo(4 * BAR + 0.5, 9);
  });

  it("Hold holds the root alone on a bass part", () => {
    const p = plan(FOUR_BARS, withEnds({ kind: "none" }, { kind: "hold", beats: 1, end: "cymbal" }), null, [part([40, 43])]);
    const held = p.events.find((e) => e.kind === "hold-chord");
    expect(held?.kind === "hold-chord" ? held.pitches : null).toEqual([36]);
  });

  it("Hold uses the last Section's last Chord", () => {
    const song: Song = [{ sceneIndex: 0, bars: 2, chords: ["1", "5"] }];
    const p = plan(song, withEnds({ kind: "none" }, { kind: "hold", beats: 1, end: "cymbal" }), null, [part([72])]);
    const held = p.events.find((e) => e.kind === "hold-chord");
    // Degree 5 in C major: G, B, D, each nearest the median pitch 72.
    expect(held?.kind === "hold-chord" ? held.pitches : null).toEqual([67, 71, 74]);
  });

  it("Hold with a roll end rolls the chord, one hold-end per note, staggered by at most 40 ms", () => {
    const p = plan(FOUR_BARS, withEnds({ kind: "none" }, { kind: "hold", beats: 2, end: "roll" }), null, [part([72])]);
    const rolled = p.events.filter((e) => e.kind === "hold-end");
    expect(rolled).toHaveLength(3);
    const times = rolled.map((e) => e.atSeconds);
    for (let i = 1; i < times.length; i++) expect((times[i] as number) - (times[i - 1] as number)).toBeLessThanOrEqual(0.04 + 1e-9);
    rolled.forEach((e) => expect(e).toMatchObject({ end: "roll", partIndex: 0 }));
  });

  it("Ritardando, 2 bars to 50%: Tempo_Curve starts at 120, ends at 60, extra time matches the closed form", () => {
    const p = plan(FOUR_BARS, withEnds({ kind: "none" }, { kind: "ritardando", bars: 2, endPercent: 50 }));
    const slowing = ritardandoSeconds(2, TEMPO, 50);
    expect(slowing).toBeCloseTo(8 * Math.LN2 * (60 / 60), 9); // 8 beats, tempo 120 to 60
    expect(p.warp(4 * BAR)).toBeCloseTo(4 + slowing, 9);
    expect(p.totalSeconds).toBeCloseTo(4 + slowing, 9);
    expect(p.tailTimeSeconds).toBe(0);
    // Tempo is 120 divided by the slope of warp.
    const h = 1e-6;
    const tempoAt = (s: number) => TEMPO / ((p.warp(s + h) - p.warp(s - h)) / (2 * h));
    expect(tempoAt(2)).toBeCloseTo(120, 3);
    expect(tempoAt(4 * BAR - 1e-3)).toBeCloseTo(60, 1);
    expect(p.warp(0)).toBe(0);
    expect(p.unwarp(p.warp(6.3))).toBeCloseTo(6.3, 9);
  });

  it("Hold and Ritardando at 80%: the hold lasts its beats at the end tempo", () => {
    const p = plan(
      FOUR_BARS,
      withEnds({ kind: "none" }, { kind: "hold-ritardando", beats: 2, end: "cymbal", bars: 2, endPercent: 80 }),
      null,
      [part([72])],
    );
    expect(p.tailTimeSeconds).toBeCloseTo((2 * 60) / 96, 9);
    expect(p.totalSeconds).toBeCloseTo(4 + ritardandoSeconds(2, TEMPO, 80) + 1.25, 9);
  });

  it("Fade, 4 bars: gain is 1 at the fade start and exactly 0 at the end of the Song", () => {
    const song: Song = [{ sceneIndex: 0, bars: 8 }];
    const p = plan(song, withEnds({ kind: "none" }, { kind: "fade", bars: 4 }));
    expect(p.tailTimeSeconds).toBe(0);
    expect(gainAt(p.gain, 0)).toBe(1);
    expect(gainAt(p.gain, 4 * BAR)).toBe(1);
    expect(gainAt(p.gain, 8 * BAR)).toBe(0);
    expect(gainAt(p.gain, 6 * BAR)).toBeGreaterThan(0);
    expect(gainAt(p.gain, 6 * BAR)).toBeLessThan(1);
    expect(p.totalSeconds).toBeCloseTo(8 * BAR, 9);
  });

  it("Cold: one Band_Hit at the end and one beat of Tail_Time", () => {
    const p = plan(FOUR_BARS, withEnds({ kind: "none" }, { kind: "cold" }), null, [part([72])]);
    expect(p.tailTimeSeconds).toBeCloseTo(BEAT, 9);
    const hits = p.events.filter((e) => e.kind === "band-hit");
    expect(hits).toHaveLength(2); // the kit hit and the one Synth_Part's chord
    hits.forEach((h) => expect(h.atSeconds).toBeCloseTo(4 * BAR, 9));
    expect(hits.filter((h) => h.partIndex === undefined)).toHaveLength(1);
    const chord = hits.find((h) => h.partIndex === 0);
    expect(chord?.pitches).toEqual([67, 72, 76]);
  });

  it("Cold with no Synth_Part in the last Scene is the kit hit alone", () => {
    const p = plan(FOUR_BARS, withEnds({ kind: "none" }, { kind: "cold" }));
    expect(p.events).toHaveLength(1);
    expect(p.events[0]).toMatchObject({ kind: "band-hit", pitches: [] });
  });
});

describe("span clamp on a one-Bar Song", () => {
  it("Ritardando over 4 bars is clamped to the one Bar", () => {
    const p = plan(ONE_BAR, withEnds({ kind: "none" }, { kind: "ritardando", bars: 4, endPercent: 80 }));
    expect(p.warp(BAR)).toBeCloseTo(ritardandoSeconds(1, TEMPO, 80), 9);
    expect(p.warp(0)).toBe(0);
  });

  it("Fade over 8 bars runs from 1 to 0 across the one Bar", () => {
    const p = plan(ONE_BAR, withEnds({ kind: "none" }, { kind: "fade", bars: 8 }));
    expect(gainAt(p.gain, 0)).toBe(1);
    expect(gainAt(p.gain, BAR)).toBe(0);
  });

  it("Fade in over 4 bars rises from 0 to 1 across the one Bar", () => {
    const p = plan(ONE_BAR, withEnds({ kind: "fade-in", bars: 4 }, { kind: "none" }));
    expect(gainAt(p.gain, 0)).toBe(0);
    expect(gainAt(p.gain, BAR)).toBe(1);
  });
});

describe("fallbacks", () => {
  it("a Pickup with no Melody_Part is treated as none", () => {
    const p = plan(FOUR_BARS, withEnds({ kind: "pickup", beats: 2 }, { kind: "none" }), null);
    expect(p.leadTimeSeconds).toBe(0);
    expect(p.events).toEqual([]);
  });

  it("a Pickup whose first notes are all out of key is treated as none", () => {
    const melody = { part: part([61, 63, 66]), partIndex: 0 };
    const p = plan(FOUR_BARS, withEnds({ kind: "pickup", beats: 2 }, { kind: "none" }), melody);
    expect(p.leadTimeSeconds).toBe(0);
    expect(p.events).toEqual([]);
  });

  it("a roll Hold_End becomes a cymbal when the last Scene has no Synth_Part", () => {
    const p = plan(FOUR_BARS, withEnds({ kind: "none" }, { kind: "hold", beats: 2, end: "roll" }), null, []);
    expect(p.tailTimeSeconds).toBeCloseTo(1, 9);
    expect(p.events).toHaveLength(1);
    expect(p.events[0]).toMatchObject({ kind: "hold-end", end: "cymbal", pitches: [] });
  });
});

describe("endsSummary", () => {
  it("names a Count-in and says what it adds", () => {
    const s = endsSummary(withEnds({ kind: "count-in", bars: 2, sound: "woodblock" }, { kind: "none" }), TEMPO);
    expect(s.intro.text).toBe("Count-in, 2 bars, woodblock");
    expect(s.intro.addedText).toBe("adds 4.0 s");
    expect(s.intro.addedSeconds).toBeCloseTo(4, 9);
    expect(s.ending.text).toBe("None");
    expect(s.ending.addedText).toBe("adds 0.0 s");
  });

  it("names a Hold and says what it adds", () => {
    const s = endsSummary(withEnds({ kind: "none" }, { kind: "hold", beats: 2, end: "cymbal" }), TEMPO);
    expect(s.ending.text).toBe("Hold, 2 beats");
    expect(s.ending.addedText).toBe("adds 1.0 s");
  });

  it("uses the singular for one bar and one beat", () => {
    expect(endsSummary(withEnds({ kind: "fade-in", bars: 1 }, { kind: "none" }), TEMPO).intro.text).toBe("Fade in, 1 bar");
    expect(endsSummary(withEnds({ kind: "none" }, { kind: "hold", beats: 1, end: "cymbal" }), TEMPO).ending.text).toBe("Hold, 1 beat");
  });

  it("a Ritardando adds the extra time over the Song tempo", () => {
    const s = endsSummary(withEnds({ kind: "none" }, { kind: "ritardando", bars: 2, endPercent: 50 }), TEMPO);
    expect(s.ending.addedSeconds).toBeCloseTo(ritardandoSeconds(2, TEMPO, 50) - 2 * BAR, 9);
    expect(s.ending.addedSeconds).toBeGreaterThan(0);
  });
});

describe("validateEnds", () => {
  it("returns a clean copy of a valid value", () => {
    const e = withEnds({ kind: "count-in", bars: 2, sound: "roll" }, { kind: "hold-ritardando", beats: 3, end: "roll", bars: 4, endPercent: 95 });
    expect(validateEnds({ ...e, extra: 1 })).toEqual(e);
    expect(validateEnds(DEFAULT_ENDS)).toEqual(DEFAULT_ENDS);
  });

  it.each<[string, unknown]>([
    ["count-in bars 3", { intro: { kind: "count-in", bars: 3, sound: "sticks" }, ending: { kind: "none" } }],
    ["count-in unknown sound", { intro: { kind: "count-in", bars: 1, sound: "drums" }, ending: { kind: "none" } }],
    ["pickup beats 4", { intro: { kind: "pickup", beats: 4 }, ending: { kind: "none" } }],
    ["fade-in bars 0", { intro: { kind: "fade-in", bars: 0 }, ending: { kind: "none" } }],
    ["hold beats 5", { intro: { kind: "none" }, ending: { kind: "hold", beats: 5, end: "cymbal" } }],
    ["hold unknown end", { intro: { kind: "none" }, ending: { kind: "hold", beats: 2, end: "gong" } }],
    ["ritardando percent 96", { intro: { kind: "none" }, ending: { kind: "ritardando", bars: 2, endPercent: 96 } }],
    ["ritardando percent 49", { intro: { kind: "none" }, ending: { kind: "ritardando", bars: 2, endPercent: 49 } }],
    ["fade bars 1", { intro: { kind: "none" }, ending: { kind: "fade", bars: 1 } }],
    ["fade bars 9", { intro: { kind: "none" }, ending: { kind: "fade", bars: 9 } }],
    ["non-integer beats", { intro: { kind: "pickup", beats: 1.5 }, ending: { kind: "none" } }],
    ["non-integer percent", { intro: { kind: "none" }, ending: { kind: "ritardando", bars: 2, endPercent: 80.5 } }],
    ["NaN bars", { intro: { kind: "none" }, ending: { kind: "fade", bars: Number.NaN } }],
    ["unknown kind", { intro: { kind: "loop" }, ending: { kind: "none" } }],
    ["missing ending", { intro: { kind: "none" } }],
    ["not a record", null],
  ])("refuses %s", (_name, value) => {
    expect(validateEnds(value)).toBeNull();
  });
});
