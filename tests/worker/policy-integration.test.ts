// Integration tests: the routes, the unlock job and the script cores call the Policy and obey it.
// Each test seeds records the real Policy would serve, then passes a stand-in Policy built by
// spreading the real one and replacing one function.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { importCatalog } from "../../src/catalog/importer.js";
import realPolicy from "../../src/catalog/policy.js";
import type { Policy } from "../../src/catalog/policy.js";
import { publish } from "../../src/catalog/publisher.js";
import { buildQueue } from "../../src/catalog/queue.js";
import { loadDiscs, loadStemsBySide } from "../../src/catalog/store.js";
import type { SideAssessment } from "../../src/catalog/types.js";
import { runUnlock } from "../../src/worker/cron/unlock.js";
import { r2ObjectPort } from "../../src/worker/d1-store.js";
import { TODAY } from "../catalog/builders.js";
import { resetStorage } from "../catalog/helpers.js";
import { call, countingBytes, db, envWith, expectRefusal, makeWorker, seedStem } from "./harness.js";
import { BIOS, SHOP, seedShop } from "./shop.js";

const NEW_YEAR = { year: 2027, month: 1, day: 1 };
const REFUSE = { allow: false, reason: "locked" } as const;

/** The real Policy with some functions replaced. */
const standIn = (over: Partial<Policy>): Policy => ({ ...realPolicy, ...over });

/** Calls every route about `cl-a-1`, a record the real Policy serves. */
const ROUTES = [
  "/api/crates",
  "/api/crates/blues",
  "/api/records/cl-a-1",
  "/api/records/cl-a-1/provenance?us=confirmed",
  "/api/search?q=alpha",
  "/api/arrivals?year=2026",
  "/audio/cl-a-1/voice?format=mp3",
] as const;

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await seedShop();
  await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(20) });
});

describe("IT-1 Catalog_API calls the Policy", () => {
  it("returns the Refusal when decideRecordPage refuses, and assesses the stored disc for the injected date", async () => {
    const assessDisc = vi.fn(realPolicy.assessDisc);
    const worker = makeWorker({ policy: standIn({ assessDisc, decideRecordPage: () => REFUSE }) });
    expect((await call(makeWorker(), "/api/records/cl-a-1")).status).toBe(200); // the real Policy serves it
    await expectRefusal(await call(worker, "/api/records/cl-a-1"));
    expect(assessDisc).toHaveBeenCalledTimes(1);
    const [disc, date] = assessDisc.mock.calls[0]!;
    expect(disc.ok && disc.value.id).toBe("cl-a");
    expect(disc.ok && disc.value.sides.map((s) => s.id)).toEqual(["cl-a-1"]);
    expect(date).toEqual(TODAY);
  });

  it("returns empty lists when the listing decision refuses", async () => {
    const refuseListing = (disc: Parameters<Policy["assessDisc"]>[0], date: Parameters<Policy["assessDisc"]>[1]) => {
      const assessed = realPolicy.assessDisc(disc, date);
      return { ...assessed, sides: assessed.sides.map((a): SideAssessment => ({ ...a, listing: REFUSE })) };
    };
    const worker = makeWorker({ policy: standIn({ assessDisc: refuseListing }) });
    const crates = (await (await call(worker, "/api/crates")).json()) as { crates: { count: number }[] };
    expect(crates.crates.map((c) => c.count)).toEqual([0, 0, 0, 0, 0]);
    for (const path of ["/api/crates/blues", "/api/search?q=alpha", "/api/arrivals?year=2026"]) {
      const body = (await (await call(worker, path)).json()) as { records: unknown[] };
      expect(body.records, path).toEqual([]);
    }
  });
});

describe("IT-2 a hidden record is absent everywhere", () => {
  it("never appears in a count, list, search or arrivals result, and every request about it is the unknown-id Refusal", async () => {
    const worker = makeWorker();
    const everything: string[] = [];
    for (const path of ["/api/crates", "/api/crates/blues", "/api/search?q=Hidden", "/api/search?q=Pending"]) {
      everything.push(await (await call(worker, path)).text());
    }
    for (const year of [2026, 2027, 2028, 2029, 2030]) everything.push(await (await call(worker, `/api/arrivals?year=${year}`)).text());
    for (const text of everything) {
      expect(text).not.toContain("hd-p-1");
      expect(text).not.toContain("Hidden Pending Waltz");
    }
    for (const path of ["/api/records/hd-p-1", "/api/records/hd-p-1/provenance?us=confirmed", "/api/records/hd-p-1/provenance", "/audio/hd-p-1/voice"]) {
      await expectRefusal(await call(worker, path));
    }
  });
});

describe("IT-3 Audio_Route calls the Policy", () => {
  it("returns the Refusal for GET and HEAD when decideAudio refuses, and never reads R2", async () => {
    const real = env.AUDIO;
    const head = vi.fn((key: string) => real.head(key));
    const get = vi.fn((key: string) => real.get(key));
    const spied = envWith({ AUDIO: { head, get } as unknown as R2Bucket });
    expect((await call(makeWorker(), "/audio/cl-a-1/voice", undefined, spied)).status).toBe(200);
    await (await call(makeWorker(), "/audio/cl-a-1/voice", undefined, spied)).arrayBuffer();
    head.mockClear();
    get.mockClear();

    const worker = makeWorker({ policy: standIn({ decideAudio: () => REFUSE }) });
    await expectRefusal(await call(worker, "/audio/cl-a-1/voice", undefined, spied));
    await expectRefusal(await call(worker, "/audio/cl-a-1/voice", { method: "HEAD" }, spied), "HEAD");
    await expectRefusal(await call(worker, "/audio/cl-a-1/voice", { headers: { range: "bytes=0-4" } }, spied));
    expect(get).not.toHaveBeenCalled();
    expect(head).not.toHaveBeenCalled();
  });
});

describe("IT-4 Provenance_Route calls the Policy", () => {
  it("returns the Refusal, never a 400, when decideProvenance refuses", async () => {
    const worker = makeWorker({ policy: standIn({ decideProvenance: () => REFUSE }) });
    for (const path of ["/api/records/cl-a-1/provenance?us=confirmed", "/api/records/cl-a-1/provenance"]) {
      await expectRefusal(await call(worker, path));
    }
  });
});

describe("IT-5 Unlock_Job calls the Policy", () => {
  const log = () => {};
  const results = () => db.all("SELECT * FROM gate_results ORDER BY side_id");

  it("writes nothing when decideUnlock skips", async () => {
    const before = await results();
    const summary = await runUnlock(db, NEW_YEAR, { policy: standIn({ decideUnlock: () => ({ action: "skip" }) }), log });
    expect(summary).toMatchObject({ evaluated: 0, becameCleared: 0, stayedLocked: 0, failed: [] });
    expect(await results()).toEqual(before);
  });

  it("writes the Policy's own result when decideUnlock updates", async () => {
    const policy = standIn({
      decideUnlock: (a) => ({ action: "update", result: { ...a.gate!, reason: "result chosen by the stand-in Policy" }, becameCleared: false }),
    });
    const summary = await runUnlock(db, NEW_YEAR, { policy, log });
    expect(summary.evaluated).toBe(4); // ar-c-1, ar-e-1, lk-n-1, lk-f-1 were locked
    expect(summary.stayedLocked).toBe(4);
    const rows = await results();
    const updated = rows.filter((r) => r.reason === "result chosen by the stand-in Policy").map((r) => r.side_id);
    expect(updated).toEqual(["ar-c-1", "ar-e-1", "lk-f-1", "lk-n-1"]);
    for (const id of ["cl-a-1", "cl-b-1", "cl-d-1"]) {
      expect(rows.find((r) => r.side_id === id)!.reason).not.toBe("result chosen by the stand-in Policy");
    }
  });
});

describe("IT-6 a throwing Policy gives the Refusal on every route", () => {
  const boom = (): never => {
    throw new Error("Policy bug");
  };

  it.each([
    ["assessDisc", { assessDisc: boom }],
    ["decideRecordPage", { decideRecordPage: boom }],
    ["decideAudio", { decideAudio: boom }],
    ["decideProvenance", { decideProvenance: boom }],
    ["parseStemRequest", { parseStemRequest: boom }],
  ] as const)("when %s throws", async (name, over) => {
    const worker = makeWorker({ policy: standIn(over as Partial<Policy>) });
    const routesThatUseIt: Record<string, readonly string[]> = {
      assessDisc: ROUTES,
      decideRecordPage: ["/api/records/cl-a-1"],
      decideAudio: ["/audio/cl-a-1/voice?format=mp3"],
      decideProvenance: ["/api/records/cl-a-1/provenance?us=confirmed"],
      parseStemRequest: ["/audio/cl-a-1/voice?format=mp3"],
    };
    for (const path of routesThatUseIt[name]!) await expectRefusal(await call(worker, path));
    if (name === "decideAudio" || name === "assessDisc") {
      await expectRefusal(await call(worker, "/audio/cl-a-1/voice", { method: "HEAD" }), "HEAD");
    }
  });
});

describe("IT-7 the script cores call the Policy", () => {
  it("importCatalog takes its counts from assessDisc", async () => {
    await resetStorage(env.DB, env.AUDIO);
    const allLocked = (disc: Parameters<Policy["assessDisc"]>[0], date: Parameters<Policy["assessDisc"]>[1]) => {
      const assessed = realPolicy.assessDisc(disc, date);
      const locked = { status: "locked" as const, recordingRule: null, songRule: null, lockReason: "missing" as const, reason: "stand-in" };
      return { ...assessed, sides: assessed.sides.map((a): SideAssessment => ({ ...a, gate: locked })) };
    };
    const plan = await importCatalog(db, SHOP, BIOS, TODAY, { withdrawMissing: false }, { policy: standIn({ assessDisc: allLocked }) });
    const sideCount = SHOP.discs.reduce((n, d) => n + d.sides.length, 0);
    expect(plan.counts).toMatchObject({ inserted: sideCount, cleared: 0, locked: sideCount });
    const stored = await db.all("SELECT DISTINCT status, lock_reason, reason FROM gate_results");
    expect(stored).toEqual([{ status: "locked", lock_reason: "missing", reason: "stand-in" }]);
  });

  it("publish stores nothing when decidePublish refuses", async () => {
    const bytes = countingBytes(30);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    const manifest = {
      format: "gramophantom-manifest/1",
      files: [
        {
          side: "cl-d-1",
          kind: "voice",
          format: "wav",
          path: "work/cl-d-1/voice.wav",
          sha256,
          bytes: bytes.length,
          kbps: null,
          sourceUrl: "https://example.org/stem",
          model: "test-model",
          version: "1.0",
          settings: {},
          quality: { snr: 1 },
          status: "published",
        },
      ],
    };
    const io = { readFile: async () => bytes };
    const bucket = r2ObjectPort(env.AUDIO);

    const refusing = await publish(manifest, io, db, bucket, TODAY, { policy: standIn({ decidePublish: () => REFUSE }) });
    expect(refusing.accepted).toEqual([]);
    expect(refusing.refused).toHaveLength(1);
    expect(await db.all("SELECT 1 FROM stems WHERE side_id = 'cl-d-1'")).toEqual([]);
    expect(await env.AUDIO.head("cl-d-1/voice.wav")).toBeNull();

    // The same manifest goes through with the real Policy.
    const accepting = await publish(manifest, io, db, bucket, TODAY, { policy: realPolicy });
    expect(accepting.accepted).toHaveLength(1);
    expect(await env.AUDIO.head("cl-d-1/voice.wav")).not.toBeNull();
  });

  it("buildQueue yields empty lists when decideQueue refuses", async () => {
    const discs = await loadDiscs(db);
    const stems = await loadStemsBySide(db);
    const real = buildQueue(discs, stems, TODAY, { policy: realPolicy });
    expect(real.separate.length + real.transcripts.length).toBeGreaterThan(0);
    const refused = buildQueue(discs, stems, TODAY, { policy: standIn({ decideQueue: () => ({ action: "skip" }) }) });
    expect(refused.separate).toEqual([]);
    expect(refused.transcripts).toEqual([]);
  });
});
