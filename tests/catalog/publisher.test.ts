import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { importCatalog } from "../../src/catalog/importer.js";
import type { ManifestFile } from "../../src/catalog/manifest.js";
import type { ObjectPort } from "../../src/catalog/ports.js";
import { publish, sha256Hex } from "../../src/catalog/publisher.js";
import type { PublishIO } from "../../src/catalog/publisher.js";
import { d1SqlPort, r2ObjectPort } from "../../src/worker/d1-store.js";
import { TODAY, makeDisc, makeFile, makeSide } from "./builders.js";
import { resetStorage } from "./helpers.js";

const db = d1SqlPort(env.DB);
const bucket = r2ObjectPort(env.AUDIO);

const BYTES = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

class MemoryIO implements PublishIO {
  files = new Map<string, Uint8Array>();
  async readFile(path: string) {
    return this.files.get(path) ?? null;
  }
}

async function fileFor(
  io: MemoryIO,
  side: string,
  overrides: Partial<ManifestFile> = {},
  bytes: Uint8Array = BYTES,
): Promise<ManifestFile> {
  const kind = overrides.kind ?? "voice";
  const format = overrides.format ?? "wav";
  const path = `pipeline/work/${side}/${kind}.${format}`;
  io.files.set(path, bytes);
  return {
    side,
    kind,
    format,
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
  };
}

const manifest = (files: unknown[]) => ({ format: "gramophantom-manifest/1", files });

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  const file = makeFile([
    makeDisc("ok", [makeSide("ok-a")]),
    makeDisc("soon", [makeSide("soon-a")], { issueYear: { value: 1926, confidence: "high" } }),
    makeDisc("ser", [makeSide("ser-a", { content: { rating: "serious", note: null } })]),
    makeDisc("pen", [makeSide("pen-a", { content: { rating: "pending", note: null } })]),
    makeDisc("wd", [makeSide("wd-a")]),
    makeDisc("nodate", [makeSide("nodate-a")], { issueYear: null }),
  ]);
  await importCatalog(db, file, new Map(), TODAY, { withdrawMissing: false });
  await db.run("UPDATE sides SET withdrawn = 1 WHERE id = 'wd-a'");
});

const stemRows = () => db.all("SELECT * FROM stems ORDER BY r2_key");

describe("publish", () => {
  it("accepts an original with empty settings and null quality", async () => {
    const io = new MemoryIO();
    const f = await fileFor(io, "ok-a", { kind: "original", settings: {}, quality: null, model: "original transfer", version: "UCSB DAHR access copy" });
    const report = await publish(manifest([f]), io, db, bucket, TODAY);
    expect(report).toEqual({ accepted: ["ok-a/original.wav"], refused: [] });
    const rows = await stemRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ settings_json: "{}", quality_json: null, status: "published" });
    expect(await bucket.get("ok-a/original.wav")).toEqual(BYTES);
  });

  it("accepts a file for a locked side whose free-on date is known", async () => {
    const io = new MemoryIO();
    const f = await fileFor(io, "soon-a");
    const report = await publish(manifest([f]), io, db, bucket, TODAY);
    expect(report.accepted).toEqual(["soon-a/voice.wav"]);
    expect((await stemRows()).map((r) => r.r2_key)).toEqual(["soon-a/voice.wav"]);
  });

  it("refuses values outside the allowed sets and stores nothing", async () => {
    const io = new MemoryIO();
    const bad = [
      await fileFor(io, "ok-a", { kind: "weird" as never }),
      await fileFor(io, "ok-a", { format: "flac" as never }),
      await fileFor(io, "ok-a", { status: "draft" as never }),
      await fileFor(io, "ok-a", { kbps: 0 }),
    ];
    const report = await publish(manifest(bad), io, db, bucket, TODAY);
    expect(report.accepted).toEqual([]);
    expect(report.refused.map((r) => r.reason)).toEqual(["bad-kind", "bad-format", "bad-file-field", "bad-file-field"]);
    expect(await stemRows()).toEqual([]);
    expect((await env.AUDIO.list()).objects).toEqual([]);
  });

  it("refuses a hash or byte-count mismatch and an unreadable file", async () => {
    const io = new MemoryIO();
    const wrongHash = await fileFor(io, "ok-a", { kind: "clean", sha256: "0".repeat(64) });
    const wrongCount = await fileFor(io, "ok-a", { kind: "dust", bytes: BYTES.length + 1 });
    const unreadable = await fileFor(io, "ok-a", { kind: "band" });
    io.files.delete(unreadable.path);
    const report = await publish(manifest([wrongHash, wrongCount, unreadable]), io, db, bucket, TODAY);
    expect(report.refused.map((r) => r.reason)).toEqual(["checksum-mismatch", "checksum-mismatch", "unreadable-file"]);
    expect(await stemRows()).toEqual([]);
    expect((await env.AUDIO.list()).objects).toEqual([]);
  });

  it("refuses hidden, pending, withdrawn, unknown and locked-no-date sides", async () => {
    const io = new MemoryIO();
    const files = [
      await fileFor(io, "ser-a"),
      await fileFor(io, "pen-a"),
      await fileFor(io, "wd-a"),
      await fileFor(io, "nowhere"),
      await fileFor(io, "nodate-a"),
    ];
    const report = await publish(manifest(files), io, db, bucket, TODAY);
    expect(report.refused).toEqual([
      { side: "ser-a", kind: "voice", reason: "rating-serious" },
      { side: "pen-a", kind: "voice", reason: "rating-pending" },
      { side: "wd-a", kind: "voice", reason: "withdrawn" },
      { side: "nowhere", kind: "voice", reason: "unknown" },
      { side: "nodate-a", kind: "voice", reason: "locked-no-date" },
    ]);
    expect(await stemRows()).toEqual([]);
  });

  it("refuses a published file with no model or version", async () => {
    const io = new MemoryIO();
    const noModel = await fileFor(io, "ok-a", { kind: "voice", model: null });
    const noVersion = await fileFor(io, "ok-a", { kind: "band", version: "  " });
    const report = await publish(manifest([noModel, noVersion]), io, db, bucket, TODAY);
    expect(report.refused.map((r) => r.reason)).toEqual(["missing-model", "missing-version"]);
  });

  it("skips a refused file, continues with the rest and reports each refusal", async () => {
    const io = new MemoryIO();
    const refused = await fileFor(io, "ser-a");
    const accepted = await fileFor(io, "ok-a", { kind: "band" });
    const report = await publish(manifest([refused, accepted]), io, db, bucket, TODAY);
    expect(report).toEqual({
      accepted: ["ok-a/band.wav"],
      refused: [{ side: "ser-a", kind: "voice", reason: "rating-serious" }],
    });
  });

  it("stores a withheld file but never marks it published", async () => {
    const io = new MemoryIO();
    const f = await fileFor(io, "ok-a", { status: "withheld", model: null, version: null });
    const report = await publish(manifest([f]), io, db, bucket, TODAY);
    expect(report.accepted).toEqual(["ok-a/voice.wav"]);
    expect((await stemRows())[0]).toMatchObject({ status: "withheld" });
  });

  it("refuses the whole manifest on a wrong format", async () => {
    const io = new MemoryIO();
    const f = await fileFor(io, "ok-a");
    const report = await publish({ format: "gramophantom-manifest/2", files: [f] }, io, db, bucket, TODAY);
    expect(report).toEqual({ accepted: [], refused: [], manifestRefused: "bad-manifest" });
    expect(await stemRows()).toEqual([]);
  });

  it("leaves D1 and R2 unchanged when the same manifest runs twice", async () => {
    const io = new MemoryIO();
    const files = [await fileFor(io, "ok-a"), await fileFor(io, "ok-a", { kind: "band", format: "mp3" })];
    let puts = 0;
    const counting: ObjectPort = {
      ...bucket,
      async put(key, bytes) {
        puts++;
        await bucket.put(key, bytes);
      },
    };
    await publish(manifest(files), io, db, counting, TODAY);
    const rows = await stemRows();
    const objects = (await env.AUDIO.list()).objects.map((o) => ({ key: o.key, size: o.size, etag: o.etag, uploaded: o.uploaded.getTime() }));
    expect(puts).toBe(2);

    const second = await publish(manifest(files), io, db, counting, TODAY);
    expect(second.accepted).toHaveLength(2);
    expect(puts).toBe(2);
    expect(await stemRows()).toEqual(rows);
    expect((await env.AUDIO.list()).objects.map((o) => ({ key: o.key, size: o.size, etag: o.etag, uploaded: o.uploaded.getTime() }))).toEqual(objects);
  });

  it("uploads again when the object is missing, and updates the row when only its metadata changed", async () => {
    const io = new MemoryIO();
    const f = await fileFor(io, "ok-a");
    await publish(manifest([f]), io, db, bucket, TODAY);
    await env.AUDIO.delete("ok-a/voice.wav");
    await publish(manifest([f]), io, db, bucket, TODAY);
    expect(await bucket.head("ok-a/voice.wav")).toEqual({ size: BYTES.length });

    await publish(manifest([{ ...f, version: "2.0.0" }]), io, db, bucket, TODAY);
    expect((await stemRows())[0]).toMatchObject({ model_version: "2.0.0" });
  });
});
