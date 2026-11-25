import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { isValidMusicalKey } from "../../src/worker/routes/tempo.js";
import { call, countingBytes, db, makeWorker, seedStem } from "./harness.js";
import { seedShop } from "./shop.js";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const worker = makeWorker();
const jsonOf = async (res: Response): Promise<Json> => (await res.json()) as Json;

describe("isValidMusicalKey", () => {
  it.each(["C minor -18c", "G major +5c", "A# minor +0c", "F# major -50c", "B major +50c"])("accepts %s", (k) => {
    expect(isValidMusicalKey(k)).toBe(true);
  });

  it.each([
    ["a flat", "Bb major +5c"],
    ["cents 99", "C major +99c"],
    ["cents 51", "C major +51c"],
    ["a wrong mode", "C dorian +5c"],
    ["no sign", "C major 5c"],
    ["no unit", "C major +5"],
    ["lower-case tonic", "c major +5c"],
    ["an empty string", ""],
  ])("refuses %s", (_label, k) => {
    expect(isValidMusicalKey(k)).toBe(false);
  });

  it("refuses a non-string", () => {
    expect(isValidMusicalKey(null)).toBe(false);
    expect(isValidMusicalKey(7)).toBe(false);
  });
});

describe("GET /api/records/:id musicalKey", () => {
  const setKey = (sideId: string, kind: string, key: string | null) =>
    db.run("UPDATE stems SET musical_key = ? WHERE side_id = ? AND kind = ?", [key, sideId, kind]);
  const bytesOf = async (path: string) => {
    const res = await call(worker, path);
    return { status: res.status, body: await res.text() };
  };

  beforeEach(async () => {
    await resetStorage(env.DB, env.AUDIO);
    await seedShop();
  });

  it("returns a valid key on the stem that has it", async () => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await setKey("cl-a-1", "voice", "C minor -18c");
    const body = await jsonOf(await call(worker, "/api/records/cl-a-1"));
    expect(body.stems[0].musicalKey).toBe("C minor -18c");
  });

  it("leaves musicalKey out when the stem has none", async () => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    const body = await jsonOf(await call(worker, "/api/records/cl-a-1"));
    expect(body.stems[0]).not.toHaveProperty("musicalKey");
  });

  it.each(["Bb major +5c", "C major +99c", "C dorian +5c"])("drops an invalid key (%s) and keeps the other marks", async (bad) => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await db.run("UPDATE stems SET tempo_map_json = ?, musical_key = ? WHERE side_id = ? AND kind = ?", [
      JSON.stringify({ medianBpm: 100, beats: [0, 1] }),
      bad,
      "cl-a-1",
      "voice",
    ]);
    const res = await call(worker, "/api/records/cl-a-1");
    expect(res.status).toBe(200);
    const stem = (await jsonOf(res)).stems[0];
    expect(stem).not.toHaveProperty("musicalKey");
    expect(stem.tempoBpm).toBe(100);
    expect(stem.beats).toEqual([0, 1]);
  });

  it("shows no musicalKey for an arriving or withheld record, and the answers do not change", async () => {
    await seedStem({ sideId: "ar-c-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await seedStem({ sideId: "hd-p-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    const arrivingBefore = await bytesOf("/api/records/ar-c-1");
    const hiddenBefore = await bytesOf("/api/records/hd-p-1");
    await setKey("ar-c-1", "voice", "C minor -18c");
    await setKey("hd-p-1", "voice", "C minor -18c");
    expect(await bytesOf("/api/records/ar-c-1")).toEqual(arrivingBefore);
    expect(await bytesOf("/api/records/hd-p-1")).toEqual(hiddenBefore);
    expect(arrivingBefore.body).not.toContain("musicalKey");
    expect(hiddenBefore.body).not.toContain("musicalKey");
  });

  it("does not put musicalKey in the withheld listing of a cleared record", async () => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await seedStem({ sideId: "cl-a-1", kind: "band", format: "mp3", bytes: countingBytes(10), status: "withheld" });
    await setKey("cl-a-1", "voice", "G major +5c");
    await setKey("cl-a-1", "band", "G major +5c");
    const body = await jsonOf(await call(worker, "/api/records/cl-a-1"));
    expect(body.withheld).toEqual([{ kind: "band" }]);
    expect(body.stems).toHaveLength(1);
    expect(body.stems[0].musicalKey).toBe("G major +5c");
  });
});
