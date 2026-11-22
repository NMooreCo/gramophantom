// Feature: pipeline, Requirement 16 criteria 6 to 10 (policy and publisher side).
// Runs in workerd with local D1 and R2, like publisher.test.ts; calls are counted through wrapper ports.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { importCatalog } from "../../src/catalog/importer.js";
import type { ManifestFile } from "../../src/catalog/manifest.js";
import policy from "../../src/catalog/policy.js";
import type { ObjectPort, SqlPort } from "../../src/catalog/ports.js";
import { publish, sha256Hex } from "../../src/catalog/publisher.js";
import type { PublishIO } from "../../src/catalog/publisher.js";
import { loadDiscBySideId } from "../../src/catalog/store.js";
import { d1SqlPort, r2ObjectPort } from "../../src/worker/d1-store.js";
import { medianBpmOf } from "../../src/worker/routes/tempo.js";
import { TODAY, makeDisc, makeFile, makeSide } from "./builders.js";
import { resetStorage } from "./helpers.js";

const db = d1SqlPort(env.DB);
const bucket = r2ObjectPort(env.AUDIO);

const BYTES = new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2]);
const KEY = "ok-a/voice.wav";

const OPTIONAL = {
  tempoMap: { medianBpm: 96.5, beats: [0, 0.6, 1.2, 1.8] },
  musicalKey: "A minor +10c",
  loopPoints: [{ startSec: 0, endSec: 2.4 }],
  durationSec: 31.5,
};

class MemoryIO implements PublishIO {
  files = new Map<string, Uint8Array>();
  async readFile(path: string) {
    return this.files.get(path) ?? null;
  }
}

async function fileFor(io: MemoryIO, side: string, overrides: Record<string, unknown> = {}, bytes = BYTES) {
  const kind = (overrides.kind as string | undefined) ?? "voice";
  const path = `pipeline/work/${side}/${kind}.wav`;
  io.files.set(path, bytes);
  return {
    side,
    kind,
    format: "wav",
    path,
    sha256: await sha256Hex(bytes),
    bytes: bytes.length,
    kbps: null,
    sourceUrl: "https://adp.library.ucsb.edu/index.php/matrix/detail/1",
    model: "separator",
    version: "1.2.3",
    settings: { chunk: 10 },
    quality: { snr: 12 },
    status: "published",
    ...overrides,
  } as unknown as ManifestFile;
}

const manifest = (files: unknown[]) => ({ format: "gramophantom-manifest/1", files });

/** Counts every D1 write and R2 put. */
function counted() {
  const calls = { writes: 0, puts: 0 };
  const countingDb: SqlPort = {
    all: (sql, params) => db.all(sql, params),
    async run(sql, params) {
      calls.writes++;
      return db.run(sql, params);
    },
    async batch(statements) {
      calls.writes++;
      return db.batch(statements);
    },
  };
  const countingBucket: ObjectPort = {
    head: (key) => bucket.head(key),
    get: (key) => bucket.get(key),
    async put(key, bytes) {
      calls.puts++;
      return bucket.put(key, bytes);
    },
  };
  return { calls, db: countingDb, bucket: countingBucket };
}

const storedRow = async () => (await db.all("SELECT * FROM stems WHERE r2_key = ?", [KEY]))[0];

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await importCatalog(db, makeFile([makeDisc("ok", [makeSide("ok-a")])]), new Map(), TODAY, { withdrawMissing: false });
});

describe("decidePublish carries the optional values (R16.7)", () => {
  it("puts the four values on the Stem row, tempo map JSON starting {\"medianBpm\":", async () => {
    const io = new MemoryIO();
    const file = await fileFor(io, "ok-a", OPTIONAL);
    const disc = await loadDiscBySideId(db, "ok-a");
    const assessment = policy.assessDisc(disc!, TODAY).sides.find((s) => s.sideId === "ok-a") ?? null;
    const decision = policy.decidePublish({ file, observed: { sha256: file.sha256, bytes: file.bytes }, assessment });
    expect(decision.allow).toBe(true);
    if (!decision.allow) return;
    const row = decision.value;
    expect(row.durationSec).toBe(31.5);
    expect(row.musicalKey).toBe("A minor +10c");
    expect(row.loopPointsJson).toBe(JSON.stringify(OPTIONAL.loopPoints));
    expect(row.tempoMapJson?.startsWith('{"medianBpm":96.5')).toBe(true);
    expect(JSON.parse(row.tempoMapJson ?? "")).toEqual(OPTIONAL.tempoMap);
  });
});

describe("publisher with optional fields", () => {
  it("writes the four columns, and the tempo route reads medianBpm from the stored text", async () => {
    const io = new MemoryIO();
    await publish(manifest([await fileFor(io, "ok-a", OPTIONAL)]), io, db, bucket, TODAY);
    const row = await storedRow();
    expect(row).toMatchObject({ duration_sec: 31.5, musical_key: "A minor +10c" });
    expect(String(row?.tempo_map_json).startsWith('{"medianBpm":')).toBe(true);
    expect(JSON.parse(String(row?.loop_points_json))).toEqual(OPTIONAL.loopPoints);
    expect(medianBpmOf(String(row?.tempo_map_json))).toBe(96.5);
    expect(typeof (JSON.parse(String(row?.tempo_map_json)) as { medianBpm: unknown }).medianBpm).toBe("number");
  });

  it("leaves the four columns NULL on a new row whose file has none", async () => {
    const io = new MemoryIO();
    await publish(manifest([await fileFor(io, "ok-a")]), io, db, bucket, TODAY);
    expect(await storedRow()).toMatchObject({ duration_sec: null, tempo_map_json: null, musical_key: null, loop_points_json: null });
  });

  it("keeps stored values when a later file has none, even when other metadata changes", async () => {
    const io = new MemoryIO();
    await publish(manifest([await fileFor(io, "ok-a", OPTIONAL)]), io, db, bucket, TODAY);
    const before = await storedRow();
    await publish(manifest([await fileFor(io, "ok-a", { version: "2.0.0" })]), io, db, bucket, TODAY);
    const after = await storedRow();
    expect(after).toMatchObject({ model_version: "2.0.0" });
    for (const col of ["duration_sec", "tempo_map_json", "musical_key", "loop_points_json"]) {
      expect(after?.[col]).toEqual(before?.[col]);
      expect(after?.[col]).not.toBeNull();
    }
  });

  it("skips a file with a bad optional field and still publishes the others", async () => {
    const io = new MemoryIO();
    const bad = await fileFor(io, "ok-a", { kind: "voice", tempoMap: { medianBpm: 0, beats: [0, 1] } });
    const nul = await fileFor(io, "ok-a", { kind: "dust", durationSec: null });
    const good = await fileFor(io, "ok-a", { kind: "band", ...OPTIONAL });
    const report = await publish(manifest([bad, nul, good]), io, db, bucket, TODAY);
    expect(report.accepted).toEqual(["ok-a/band.wav"]);
    expect(report.refused.map((r) => r.reason)).toEqual(["bad-file-field", "bad-file-field"]);
    expect((await db.all("SELECT r2_key FROM stems")).map((r) => r.r2_key)).toEqual(["ok-a/band.wav"]);
    expect((await env.AUDIO.list()).objects.map((o) => o.key)).toEqual(["ok-a/band.wav"]);
  });

  it("changes nothing when the same manifest runs again: no D1 write, no R2 put", async () => {
    const io = new MemoryIO();
    const files = [await fileFor(io, "ok-a", OPTIONAL), await fileFor(io, "ok-a", { kind: "band" })];
    const first = counted();
    await publish(manifest(files), io, first.db, first.bucket, TODAY);
    expect(first.calls).toEqual({ writes: 2, puts: 2 });
    const rows = await db.all("SELECT * FROM stems ORDER BY r2_key");

    const second = counted();
    const report = await publish(manifest(files), io, second.db, second.bucket, TODAY);
    expect(report.accepted).toHaveLength(2);
    expect(second.calls).toEqual({ writes: 0, puts: 0 });
    expect(await db.all("SELECT * FROM stems ORDER BY r2_key")).toEqual(rows);
  });

  it("updates the columns and writes no R2 object when only the optional values differ", async () => {
    const io = new MemoryIO();
    await publish(manifest([await fileFor(io, "ok-a", OPTIONAL)]), io, db, bucket, TODAY);

    const changed = {
      tempoMap: { medianBpm: 101, beats: [0, 0.5, 1] },
      musicalKey: "C major -5c",
      loopPoints: [{ startSec: 1, endSec: 3 }],
      durationSec: 40,
    };
    const run = counted();
    const report = await publish(manifest([await fileFor(io, "ok-a", changed)]), io, run.db, run.bucket, TODAY);
    expect(report.accepted).toEqual([KEY]);
    expect(run.calls).toEqual({ writes: 1, puts: 0 });
    const row = await storedRow();
    expect(row).toMatchObject({ duration_sec: 40, musical_key: "C major -5c" });
    expect(String(row?.tempo_map_json).startsWith('{"medianBpm":101')).toBe(true);
    expect(JSON.parse(String(row?.loop_points_json))).toEqual(changed.loopPoints);
  });
});
