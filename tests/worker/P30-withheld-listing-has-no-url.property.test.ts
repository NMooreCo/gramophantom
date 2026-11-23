// P30 - A withheld stem never carries a URL or bytes in any response field.
// Seeds withheld and published stem rows (with distinctive sizes, checksums, tempo and loop marks on
// the withheld ones) into the local D1 and R2 bindings, then reads the record route and the audio route.
// Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.7, 9.8, 9.9, 10.6

import { env } from "cloudflare:workers";
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { call, db, expectRefusal, headersOf, makeWorker, seedStem } from "./harness.js";
import { seedShop } from "./shop.js";
import type { StemFormat, StemKind } from "../../src/catalog/types.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const worker = makeWorker();

const KINDS = ["voice", "band", "instrument-banjo", "instrument-fiddle", "instrument-piano", "instrument-bass", "clean"] as const;
const FORMATS = ["mp3", "wav"] as const;
type Slot = "none" | "published" | "withheld";

/** Values that only a withheld row carries. Any of them in a response is a leak. */
const WITHHELD_BYTES = 31337;
const WITHHELD_SHA = "b".repeat(64);
const WITHHELD_MARKERS = [String(WITHHELD_BYTES), WITHHELD_SHA, "133.7", "0.1234", "0.5678", "1.2345", "0.1111", "9.8765"];
const WITHHELD_TEMPO = '{"medianBpm":133.7,"beats":[0.1234,0.5678,1.2345]}';
const WITHHELD_LOOPS = '[{"startSec":0.1111,"endSec":9.8765}]';
const PUBLISHED_TEMPO = '{"medianBpm":90,"beats":[0.25,0.75]}';

const slotArb = fc.constantFrom<Slot>("none", "published", "withheld");
const gridArb = fc.array(fc.array(slotArb, { minLength: FORMATS.length, maxLength: FORMATS.length }), {
  minLength: KINDS.length,
  maxLength: KINDS.length,
});

interface Row {
  kind: StemKind;
  format: StemFormat;
  slot: "published" | "withheld";
}

const rowsOf = (grid: Slot[][]): Row[] => {
  const rows: Row[] = [];
  KINDS.forEach((kind, k) =>
    FORMATS.forEach((format, f) => {
      const slot = grid[k]![f]!;
      if (slot !== "none") rows.push({ kind, format, slot });
    }),
  );
  return rows;
};

async function clearStems(): Promise<void> {
  await db.run("DELETE FROM stems");
  const listed = await env.AUDIO.list();
  for (const o of listed.objects) await env.AUDIO.delete(o.key);
}

async function seedRow(sideId: string, row: Row): Promise<void> {
  const withheld = row.slot === "withheld";
  await seedStem({
    sideId,
    kind: row.kind,
    format: row.format,
    bytes: new Uint8Array(40),
    status: row.slot,
    ...(withheld ? { claimedBytes: WITHHELD_BYTES } : {}),
  });
  await db.run("UPDATE stems SET sha256 = ?, tempo_map_json = ?, loop_points_json = ? WHERE side_id = ? AND kind = ? AND format = ?", [
    withheld ? WITHHELD_SHA : "a".repeat(64),
    withheld ? WITHHELD_TEMPO : PUBLISHED_TEMPO,
    withheld ? WITHHELD_LOOPS : '[{"startSec":1,"endSec":2}]',
    sideId,
    row.kind,
    row.format,
  ]);
}

function expectedWithheld(rows: Row[]): string[] {
  const published = new Set(rows.filter((r) => r.slot === "published").map((r) => r.kind));
  const kinds = new Set(rows.filter((r) => r.slot === "withheld" && !published.has(r.kind)).map((r) => r.kind as string));
  const out: string[] = [];
  if (kinds.has("voice")) out.push("voice");
  if (kinds.has("band")) out.push("band");
  const instruments = rows
    .filter((r) => r.slot === "withheld" && kinds.has(r.kind) && r.kind.startsWith("instrument-"))
    .map((r) => `${r.kind}.${r.format}`)
    .sort();
  for (const key of instruments) {
    const kind = key.slice(0, key.lastIndexOf("."));
    if (!out.includes(kind)) out.push(kind);
  }
  return out;
}

beforeAll(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await seedShop();
});

describe("P30 - a withheld stem never carries a URL or bytes", () => {
  it("P30 holds for any mix of published and withheld stems", { timeout: 300_000 }, async () => {
    await fc.assert(
      fc.asyncProperty(gridArb, async (grid) => {
        const rows = rowsOf(grid);
        await clearStems();
        for (const row of rows) await seedRow("cl-a-1", row);
        // An arriving record with a withheld stem must show none of it either.
        await seedRow("ar-c-1", { kind: "voice", format: "mp3", slot: "withheld" });

        const res = await call(worker, "/api/records/cl-a-1");
        expect(res.status).toBe(200);
        const text = await res.text();
        const body: Json = JSON.parse(text);

        // List order and shape.
        const want = expectedWithheld(rows);
        if (want.length === 0) {
          expect("withheld" in body).toBe(false);
        } else {
          expect(body.withheld).toEqual(want.map((kind) => ({ kind })));
          for (const entry of body.withheld) expect(Object.keys(entry)).toEqual(["kind"]);
        }

        // Nothing from a withheld row appears anywhere in the response.
        for (const marker of WITHHELD_MARKERS) expect(text).not.toContain(marker);
        for (const kind of want) expect(text).not.toContain(`/audio/cl-a-1/${kind}`);
        const withheldOnly = new Set(want);
        const publishedKeys = rows.filter((r) => r.slot === "published").map((r) => `${r.kind}.${r.format}`);
        const stems: Json[] = body.stems ?? [];
        expect(stems.map((s) => `${s.kind}.${s.format}`).sort()).toEqual([...publishedKeys].sort());
        for (const s of stems) {
          expect(withheldOnly.has(s.kind)).toBe(false);
          expect(s.tempoBpm).toBe(90);
          expect(s.beats).toEqual([0.25, 0.75]);
        }

        // The audio route treats every withheld kind as an unknown record.
        const unknown = await call(worker, "/audio/zz-unknown-1/voice");
        for (const row of rows.filter((r) => r.slot === "withheld")) {
          const hasPublishedFormat = rows.some((r) => r.slot === "published" && r.kind === row.kind && r.format === row.format);
          if (hasPublishedFormat) continue;
          const path = `/audio/cl-a-1/${row.kind}?format=${row.format}`;
          const got = await call(worker, path);
          await expectRefusal(got.clone());
          expect(got.status).toBe(unknown.status);
          expect(headersOf(got)).toEqual(headersOf(unknown));
          expect(await got.text()).toBe(await unknown.clone().text());
        }
        for (const kind of want) {
          const got = await call(worker, `/audio/cl-a-1/${kind}`);
          expect(got.status).toBe(unknown.status);
          expect(headersOf(got)).toEqual(headersOf(unknown));
          expect(await got.text()).toBe(await unknown.clone().text());
        }

        // Arriving record: no stems, no withheld, no marks.
        const arriving = await call(worker, "/api/records/ar-c-1");
        const arrivingText = await arriving.text();
        for (const marker of WITHHELD_MARKERS) expect(arrivingText).not.toContain(marker);
        const arrivingBody: Json = JSON.parse(arrivingText);
        for (const key of ["withheld", "stems", "beats", "loopPoints"]) expect(key in arrivingBody).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it("P30 regression: only a withheld voice gives exactly one entry with the single field kind", async () => {
    await clearStems();
    await seedRow("cl-a-1", { kind: "voice", format: "mp3", slot: "withheld" });
    const body: Json = await (await call(worker, "/api/records/cl-a-1")).json();
    expect(body.withheld).toEqual([{ kind: "voice" }]);
    expect(body.stems).toEqual([]);
  });
});
