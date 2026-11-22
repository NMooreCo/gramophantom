import { describe, expect, it } from "vitest";
import { parseManifestFile } from "../../src/catalog/manifest.js";

const base = (): Record<string, unknown> => ({
  side: "side-1",
  kind: "voice",
  format: "wav",
  path: "side-1/voice.wav",
  sha256: "a".repeat(64),
  bytes: 10,
  kbps: null,
  sourceUrl: "https://adp.library.ucsb.edu/index.php/matrix/detail/1",
  model: "m",
  version: "1",
  settings: {},
  quality: { score: 1 },
  status: "published",
});

const withKey = (key: string, value: unknown): Record<string, unknown> => ({ ...base(), [key]: value });
const beatsOf = (n: number): number[] => Array.from({ length: n }, (_, i) => i * 0.5);
const tempo = (medianBpm: number, beats: unknown): Record<string, unknown> =>
  withKey("tempoMap", { medianBpm, beats });
const loops = (n: number): { startSec: number; endSec: number }[] =>
  Array.from({ length: n }, (_, i) => ({ startSec: i, endSec: i + 0.5 }));

const accepted = (f: unknown): boolean => parseManifestFile(f).allow;
const refusedField = (f: unknown): void => {
  expect(parseManifestFile(f)).toEqual({ allow: false, reason: "bad-file-field" });
};

describe("parseManifestFile optional fields", () => {
  it("accepts a file with none of the optional fields and returns none of them", () => {
    const r = parseManifestFile(base());
    expect(r.allow).toBe(true);
    if (!r.allow) return;
    for (const k of ["tempoMap", "musicalKey", "loopPoints", "durationSec"]) {
      expect(Object.prototype.hasOwnProperty.call(r.value, k)).toBe(false);
    }
  });

  it("accepts all four optional fields and returns them", () => {
    const file = {
      ...base(),
      tempoMap: { medianBpm: 120, beats: [0, 0.5, 1] },
      musicalKey: "A minor",
      loopPoints: [{ startSec: 0, endSec: 2 }],
      durationSec: 30,
    };
    const r = parseManifestFile(file);
    expect(r.allow).toBe(true);
    if (!r.allow) return;
    expect(r.value.tempoMap).toEqual(file.tempoMap);
    expect(r.value.musicalKey).toBe("A minor");
    expect(r.value.loopPoints).toEqual(file.loopPoints);
    expect(r.value.durationSec).toBe(30);
  });

  it("returns only the optional fields that are present", () => {
    const r = parseManifestFile(withKey("musicalKey", "C"));
    expect(r.allow).toBe(true);
    if (!r.allow) return;
    expect(Object.keys(r.value)).toContain("musicalKey");
    expect(Object.keys(r.value)).not.toContain("tempoMap");
    expect(Object.keys(r.value)).not.toContain("loopPoints");
    expect(Object.keys(r.value)).not.toContain("durationSec");
  });

  it("refuses a fifth extra key", () => {
    const file = { ...base(), tempoMap: { medianBpm: 120, beats: [0, 1] }, musicalKey: "C", loopPoints: loops(1), durationSec: 5, extra: 1 };
    refusedField(file);
    refusedField(withKey("extra", 1));
  });

  it("refuses null for each optional field", () => {
    for (const k of ["tempoMap", "musicalKey", "loopPoints", "durationSec"]) refusedField(withKey(k, null));
  });

  it("refuses wrong types", () => {
    refusedField(withKey("tempoMap", "fast"));
    refusedField(withKey("tempoMap", [120]));
    refusedField(tempo(120, "0,1"));
    refusedField(tempo("120" as unknown as number, [0, 1]));
    refusedField(tempo(120, ["0", "1"]));
    refusedField(withKey("tempoMap", { medianBpm: 120, beats: [0, 1], extra: 1 }));
    refusedField(withKey("tempoMap", { medianBpm: 120 }));
    refusedField(withKey("musicalKey", 5));
    refusedField(withKey("loopPoints", { startSec: 0, endSec: 1 }));
    refusedField(withKey("loopPoints", [[0, 1]]));
    refusedField(withKey("loopPoints", [{ startSec: "0", endSec: 1 }]));
    refusedField(withKey("loopPoints", [{ startSec: 0, endSec: 1, extra: 1 }]));
    refusedField(withKey("durationSec", "30"));
  });

  describe("tempoMap bounds", () => {
    it("medianBpm: 0 refused, 400 accepted, 400.01 refused", () => {
      refusedField(tempo(0, [0, 1]));
      expect(accepted(tempo(400, [0, 1]))).toBe(true);
      refusedField(tempo(400.01, [0, 1]));
      expect(accepted(tempo(0.01, [0, 1]))).toBe(true);
      refusedField(tempo(-1, [0, 1]));
    });

    it("beats count: 1 refused, 2 accepted, 20000 accepted, 20001 refused", () => {
      refusedField(tempo(120, beatsOf(0)));
      refusedField(tempo(120, beatsOf(1)));
      expect(accepted(tempo(120, beatsOf(2)))).toBe(true);
      expect(accepted(tempo(120, beatsOf(20000)))).toBe(true);
      refusedField(tempo(120, beatsOf(20001)));
    });

    it("beats must strictly increase", () => {
      refusedField(tempo(120, [0, 1, 1]));
      refusedField(tempo(120, [0, 2, 1]));
      refusedField(tempo(120, [1, 0]));
    });

    it("a negative beat is refused; a beat at 0 is accepted", () => {
      refusedField(tempo(120, [-0.5, 1]));
      expect(accepted(tempo(120, [0, 1]))).toBe(true);
    });

    it("non-finite numbers are refused", () => {
      for (const n of [NaN, Infinity, -Infinity]) {
        refusedField(tempo(n, [0, 1]));
        refusedField(tempo(120, [0, n]));
        refusedField(tempo(120, [n, 1]));
      }
    });
  });

  describe("musicalKey bounds", () => {
    it("length 0 refused, 1 accepted, 64 accepted, 65 refused", () => {
      refusedField(withKey("musicalKey", ""));
      expect(accepted(withKey("musicalKey", "C"))).toBe(true);
      expect(accepted(withKey("musicalKey", "k".repeat(64)))).toBe(true);
      refusedField(withKey("musicalKey", "k".repeat(65)));
    });

    it("whitespace only is refused", () => {
      refusedField(withKey("musicalKey", " "));
      refusedField(withKey("musicalKey", " \t\n "));
    });
  });

  describe("loopPoints bounds", () => {
    it("count 0 refused, 1 accepted, 16 accepted, 17 refused", () => {
      refusedField(withKey("loopPoints", loops(0)));
      expect(accepted(withKey("loopPoints", loops(1)))).toBe(true);
      expect(accepted(withKey("loopPoints", loops(16)))).toBe(true);
      refusedField(withKey("loopPoints", loops(17)));
    });

    it("startSec equal to endSec is refused; startSec above endSec is refused", () => {
      refusedField(withKey("loopPoints", [{ startSec: 1, endSec: 1 }]));
      refusedField(withKey("loopPoints", [{ startSec: 2, endSec: 1 }]));
    });

    it("negative startSec refused; startSec 0 accepted", () => {
      refusedField(withKey("loopPoints", [{ startSec: -0.1, endSec: 1 }]));
      expect(accepted(withKey("loopPoints", [{ startSec: 0, endSec: 1 }]))).toBe(true);
    });

    it("non-finite numbers are refused", () => {
      for (const n of [NaN, Infinity, -Infinity]) {
        refusedField(withKey("loopPoints", [{ startSec: 0, endSec: n }]));
        refusedField(withKey("loopPoints", [{ startSec: n, endSec: 1 }]));
      }
    });
  });

  describe("durationSec bounds", () => {
    it("0 refused, 3600 accepted, 3600.01 refused", () => {
      refusedField(withKey("durationSec", 0));
      expect(accepted(withKey("durationSec", 3600))).toBe(true);
      refusedField(withKey("durationSec", 3600.01));
      expect(accepted(withKey("durationSec", 0.01))).toBe(true);
      refusedField(withKey("durationSec", -1));
    });

    it("non-finite numbers are refused", () => {
      for (const n of [NaN, Infinity, -Infinity]) refusedField(withKey("durationSec", n));
    });
  });
});
