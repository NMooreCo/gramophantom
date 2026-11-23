import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { beatsOf, loopPointsOf } from "../../src/worker/routes/tempo.js";
import { call, countingBytes, db, headersOf, makeWorker, seedStem } from "./harness.js";
import { seedShop } from "./shop.js";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const worker = makeWorker();
const jsonOf = async (res: Response): Promise<Json> => (await res.json()) as Json;

const beatsJson = (beats: unknown) => JSON.stringify({ beats });
const ramp = (n: number) => Array.from({ length: n }, (_, i) => i * 0.5);
const pairs = (n: number) => Array.from({ length: n }, (_, i) => ({ startSec: i, endSec: i + 0.5 }));

describe("beatsOf", () => {
  it("accepts 2 beats and 20,000 beats", () => {
    expect(beatsOf(beatsJson([0, 0.5]))).toEqual([0, 0.5]);
    expect(beatsOf(beatsJson(ramp(20000)))).toHaveLength(20000);
  });

  it.each([
    ["no beats", beatsJson([])],
    ["1 beat", beatsJson([1])],
    ["20,001 beats", beatsJson(ramp(20001))],
    ["equal neighbours", beatsJson([0, 1, 1])],
    ["decreasing", beatsJson([0, 2, 1])],
    ["a negative time", beatsJson([-1, 0, 1])],
    ["a NaN stored as null", beatsJson([0, Number.NaN, 2])],
    ["a string time", beatsJson([0, "1"])],
    ["beats not an array", JSON.stringify({ beats: 3 })],
    ["no beats key", JSON.stringify({ medianBpm: 90 })],
    ["not json", "not json"],
    ["an empty string", ""],
  ])("returns null for %s", (_label, input) => {
    expect(beatsOf(input)).toBeNull();
  });

  it("returns null for a null column", () => {
    expect(beatsOf(null)).toBeNull();
  });

  it("accepts a first beat at 0", () => {
    expect(beatsOf(beatsJson([0, 1]))).not.toBeNull();
  });
});

describe("loopPointsOf", () => {
  it("accepts 1 pair and 16 pairs", () => {
    expect(loopPointsOf(JSON.stringify(pairs(1)))).toEqual(pairs(1));
    expect(loopPointsOf(JSON.stringify(pairs(16)))).toHaveLength(16);
  });

  it.each([
    ["no pairs", JSON.stringify([])],
    ["17 pairs", JSON.stringify(pairs(17))],
    ["end equal to start", JSON.stringify([{ startSec: 2, endSec: 2 }])],
    ["end before start", JSON.stringify([{ startSec: 2, endSec: 1 }])],
    ["a negative start", JSON.stringify([{ startSec: -1, endSec: 1 }])],
    ["a NaN stored as null", JSON.stringify([{ startSec: 0, endSec: Number.NaN }])],
    ["one bad pair among good ones", JSON.stringify([...pairs(2), { startSec: 5, endSec: 5 }])],
    ["a missing end", JSON.stringify([{ startSec: 1 }])],
    ["not an array", JSON.stringify({ startSec: 0, endSec: 1 })],
    ["not json", "{"],
  ])("returns null for %s", (_label, input) => {
    expect(loopPointsOf(input)).toBeNull();
  });

  it("returns null for a null column", () => {
    expect(loopPointsOf(null)).toBeNull();
  });
});

describe("GET /api/records/:id marks", () => {
  const setCols = (sideId: string, kind: string, tempo: string | null, loops: string | null) =>
    db.run("UPDATE stems SET tempo_map_json = ?, loop_points_json = ? WHERE side_id = ? AND kind = ?", [tempo, loops, sideId, kind]);
  const bytesOf = async (path: string) => {
    const res = await call(worker, path);
    return { status: res.status, headers: headersOf(res), body: await res.text() };
  };

  beforeEach(async () => {
    await resetStorage(env.DB, env.AUDIO);
    await seedShop();
  });

  it("returns valid beats and loopPoints on the stem that has them", async () => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await setCols("cl-a-1", "voice", JSON.stringify({ medianBpm: 120, beats: [0, 0.5, 1] }), JSON.stringify(pairs(2)));
    const body = await jsonOf(await call(worker, "/api/records/cl-a-1"));
    expect(body.stems[0]).toMatchObject({ tempoBpm: 120, beats: [0, 0.5, 1], loopPoints: pairs(2) });
  });

  it("still returns loopPoints and tempoBpm when beats is bad", async () => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await setCols("cl-a-1", "voice", JSON.stringify({ medianBpm: 100, beats: [2, 1] }), JSON.stringify(pairs(1)));
    const res = await call(worker, "/api/records/cl-a-1");
    expect(res.status).toBe(200);
    const stem = (await jsonOf(res)).stems[0];
    expect(stem).not.toHaveProperty("beats");
    expect(stem.tempoBpm).toBe(100);
    expect(stem.loopPoints).toEqual(pairs(1));
  });

  it("still returns beats when loopPoints is bad", async () => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await setCols("cl-a-1", "voice", JSON.stringify({ beats: [0, 1] }), "garbage");
    const stem = (await jsonOf(await call(worker, "/api/records/cl-a-1"))).stems[0];
    expect(stem.beats).toEqual([0, 1]);
    expect(stem).not.toHaveProperty("loopPoints");
  });

  it("answers an arriving record and a refusal with no withheld, beats or loopPoints, as before", async () => {
    await seedStem({ sideId: "ar-c-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await seedStem({ sideId: "ar-c-1", kind: "band", format: "mp3", bytes: countingBytes(10), status: "withheld" });
    await seedStem({ sideId: "hd-p-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await seedStem({ sideId: "hd-p-1", kind: "band", format: "mp3", bytes: countingBytes(10), status: "withheld" });
    const arrivingBefore = await bytesOf("/api/records/ar-c-1");
    const hiddenBefore = await bytesOf("/api/records/hd-p-1");
    await setCols("ar-c-1", "voice", JSON.stringify({ medianBpm: 90, beats: [0, 1] }), JSON.stringify(pairs(1)));
    await setCols("hd-p-1", "voice", JSON.stringify({ medianBpm: 90, beats: [0, 1] }), JSON.stringify(pairs(1)));
    expect(await bytesOf("/api/records/ar-c-1")).toEqual(arrivingBefore);
    expect(await bytesOf("/api/records/hd-p-1")).toEqual(hiddenBefore);
    for (const key of ["withheld", "beats", "loopPoints", "stems"]) expect(arrivingBefore.body).not.toContain(`"${key}"`);
    for (const key of ["withheld", "beats", "loopPoints"]) expect(hiddenBefore.body).not.toContain(`"${key}"`);
    expect(hiddenBefore).toEqual(await bytesOf("/api/records/no-such-side"));
  });

  it("answers a locked record with no date as the refusal, with no withheld, beats or loopPoints", async () => {
    await seedStem({ sideId: "lk-n-1", kind: "band", format: "mp3", bytes: countingBytes(10), status: "withheld" });
    await seedStem({ sideId: "lk-n-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await setCols("lk-n-1", "voice", JSON.stringify({ beats: [0, 1] }), JSON.stringify(pairs(1)));
    const out = await bytesOf("/api/records/lk-n-1");
    expect(out).toEqual(await bytesOf("/api/records/no-such-side"));
    for (const key of ["withheld", "beats", "loopPoints"]) expect(out.body).not.toContain(`"${key}"`);
  });

  it("returns stems: [] and the withheld list when no stem is published", async () => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10), status: "withheld" });
    await seedStem({ sideId: "cl-a-1", kind: "band", format: "mp3", bytes: countingBytes(10), status: "withheld" });
    const res = await call(worker, "/api/records/cl-a-1");
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.stems).toEqual([]);
    expect(body.withheld).toEqual([{ kind: "voice" }, { kind: "band" }]);
  });

  it("has no withheld key when no stem is withheld", async () => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    const body = await jsonOf(await call(worker, "/api/records/cl-a-1"));
    expect(body.stems).toHaveLength(1);
    expect(body).not.toHaveProperty("withheld");
  });
});
