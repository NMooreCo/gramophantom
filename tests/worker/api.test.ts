import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { brokenDb, call, countingBytes, db, envWith, expectRefusal, headersOf, makeWorker, seedStem } from "./harness.js";
import { CLEARED, HIDDEN, ISSUE_NOTE, MILD_NOTE, SONG_NOTE, seedShop } from "./shop.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const jsonOf = async (r: Response): Promise<Json> => r.json();

const worker = makeWorker();

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await seedShop();
});

describe("GET /api/crates", () => {
  it("lists the five crates in order with display names and counts of Listable records", async () => {
    const res = await call(worker, "/api/crates");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect((await jsonOf(res)).crates).toEqual([
      { crate: "blues", name: "Blues", count: 1 },
      { crate: "hot-jazz", name: "Hot Jazz", count: 1 },
      { crate: "dance-band", name: "Dance Band", count: 1 },
      { crate: "old-time", name: "Old-Time", count: 1 },
      { crate: "stage-and-parlor", name: "Stage and Parlor", count: 1 },
    ]);
  });
});

describe("GET /api/crates/:crate", () => {
  it("lists a crate's Listable records with artist, title, year, style, id and status", async () => {
    const body = await jsonOf(await call(worker, "/api/crates/blues"));
    expect(body).toMatchObject({ crate: "blues", name: "Blues" });
    expect(body.records).toEqual([
      { id: "cl-a-1", artist: "Alpha Band", title: "Alpha Blues", year: 1925, style: "Blues", status: "cleared" },
    ]);
  });

  it("lists an arriving record with its free-on date", async () => {
    const body = await jsonOf(await call(worker, "/api/crates/dance-band"));
    expect(body.records).toEqual([
      { id: "ar-c-1", artist: "Gamma Orchestra", title: "Gamma Dance", year: 1926, style: "Dance Band", status: "arriving", freeOn: "2027-01-01" },
    ]);
  });

  it("gives a mild record its content note", async () => {
    const body = await jsonOf(await call(worker, "/api/crates/hot-jazz"));
    expect(body.records).toHaveLength(1);
    expect(body.records[0]).toMatchObject({ id: "cl-b-1", contentNote: MILD_NOTE });
  });

  it("answers an unknown crate with the Refusal", async () => {
    for (const path of ["/api/crates/jazz", "/api/crates/Blues", "/api/crates/", "/api/crates/blues/extra"]) {
      await expectRefusal(await call(worker, path));
    }
  });
});

describe("GET /api/records/:id", () => {
  it("returns a cleared record's sleeve, credits, evidence, rights and published stems", async () => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await seedStem({ sideId: "cl-a-1", kind: "band", format: "mp3", bytes: countingBytes(10), status: "withheld" });
    const res = await call(worker, "/api/records/cl-a-1");
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body).toMatchObject({
      id: "cl-a-1",
      status: "cleared",
      sleeve: {
        title: "Alpha Blues",
        performers: "Alpha Band",
        personnel: ["Ann Player", "Ben Reed"],
        year: 1925,
        label: "Label",
        catalogNumber: "Cat 1",
        recorded: null,
        crate: "blues",
      },
      credit: "Credit line.",
      archiveCredit: {
        text: "UCSB Library, Discography of American Historical Recordings",
        url: "https://adp.library.ucsb.edu/index.php/matrix/detail/1",
      },
      rights: { rule: { recording: "1923-1946", song: "song-term" }, freeOn: "2026-01-01", evaluatedOn: "2026-11-20" },
    });
    expect(body.rights.reason.length).toBeGreaterThan(0);
    expect(body.stems).toEqual([{ kind: "voice", format: "mp3", bytes: 10, url: "/audio/cl-a-1/voice?format=mp3" }]);
    expect(body).not.toHaveProperty("contentNote");
  });

  it("shows each evidence notes field with the evidence it explains", async () => {
    const body = await jsonOf(await call(worker, "/api/records/cl-a-1"));
    expect(body.evidence.issue).toEqual({
      items: [{ url: "https://example.org/issue", quote: "Jan 1925 supplement", kind: "supplement" }],
      notes: ISSUE_NOTE,
      usIssueNotes: null,
    });
    expect(body.evidence.song).toEqual({
      composers: ["A. Composer"],
      items: [{ url: "https://example.org/song", quote: "Words and music by A. Composer", kind: "label" }],
      notes: SONG_NOTE,
    });
  });

  it("includes an approved bio with its sources, and no bio field when there is none", async () => {
    const withBio = await jsonOf(await call(worker, "/api/records/cl-a-1"));
    expect(withBio.bio).toEqual({ text: "Alpha Band recorded for a small label in 1925.", sources: ["https://example.org/bio"] });
    const without = await jsonOf(await call(worker, "/api/records/cl-d-1"));
    expect(without).not.toHaveProperty("bio");
    expect(without.credit).toBe("Credit line.");
    expect(without.archiveCredit.text).toBe("UCSB Library, Discography of American Historical Recordings");
  });

  it("gives a mild record its content note, and a none record no note", async () => {
    expect((await jsonOf(await call(worker, "/api/records/cl-b-1"))).contentNote).toBe(MILD_NOTE);
    expect(await jsonOf(await call(worker, "/api/records/cl-d-1"))).not.toHaveProperty("contentNote");
  });

  it("lists an arriving record with its free-on date, no audio and no stems key", async () => {
    await seedStem({ sideId: "ar-c-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    const body = await jsonOf(await call(worker, "/api/records/ar-c-1"));
    expect(body).toMatchObject({ id: "ar-c-1", status: "arriving", freeOn: "2027-01-01" });
    expect(Object.keys(body)).not.toContain("stems");
  });

  it("answers hidden, locked-with-no-date, unknown and malformed ids with identical Refusals", async () => {
    const ids = [...HIDDEN, "no-such-side", "Bad_Id!", "a".repeat(101), "%E0%A4%A"];
    for (const id of ids) await expectRefusal(await call(worker, `/api/records/${id}`));
  });

  it("does not serve a stale stored result", async () => {
    // Hand-edit the cache so the stored result says cleared for a side that is still locked.
    await db.run("UPDATE gate_results SET status = 'cleared', lock_reason = NULL WHERE side_id = 'ar-c-1'");
    await seedStem({ sideId: "ar-c-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    const body = await jsonOf(await call(worker, "/api/records/ar-c-1"));
    expect(body.status).toBe("arriving");
    expect(body).not.toHaveProperty("stems");
    await expectRefusal(await call(worker, "/audio/ar-c-1/voice?format=mp3"));
    // And a stored "locked" for a cleared side does not hide it.
    await db.run("UPDATE gate_results SET status = 'locked', lock_reason = 'missing' WHERE side_id = 'cl-d-1'");
    expect((await jsonOf(await call(worker, "/api/records/cl-d-1"))).status).toBe("cleared");
  });

  it("re-runs the gate for the date: the same record is cleared once January 1 arrives", async () => {
    await seedStem({ sideId: "ar-c-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    const later = makeWorker({ now: () => Date.UTC(2027, 0, 1, 12) });
    const body = await jsonOf(await call(later, "/api/records/ar-c-1"));
    expect(body.status).toBe("cleared");
    expect(body.stems).toHaveLength(1);
    const before = makeWorker({ now: () => Date.UTC(2027, 0, 1, 11, 59) });
    expect((await jsonOf(await call(before, "/api/records/ar-c-1"))).status).toBe("arriving");
  });
});

describe("GET /api/search", () => {
  const titles = async (q: string) => (await jsonOf(await call(worker, `/api/search?q=${encodeURIComponent(q)}`))).records.map((r: Json) => r.id);

  it("matches title, performers and personnel, ignoring case", async () => {
    expect(await titles("alpha")).toEqual(["cl-a-1"]);
    expect(await titles("BETA ORCH")).toEqual(["cl-b-1"]);
    expect(await titles("cy horn")).toEqual(["cl-b-1"]);
    expect(await titles("parlor song")).toEqual(["cl-d-1"]);
  });

  it("finds arriving records and never finds hidden ones", async () => {
    expect(await titles("gamma")).toEqual(["ar-c-1"]);
    for (const q of ["Hidden", "Pending", "Serious", "Withdrawn", "Unknown Year", "Foreign", "Mystery"]) {
      expect(await titles(q), q).toEqual([]);
    }
  });

  it("trims the query before matching", async () => {
    expect(await titles("  alpha  ")).toEqual(["cl-a-1"]);
  });

  it("answers 400 for a missing, empty, blank or too long q", async () => {
    for (const path of ["/api/search", "/api/search?q=", "/api/search?q=%20%20", `/api/search?q=${"a".repeat(101)}`]) {
      const res = await call(worker, path);
      expect(res.status, path).toBe(400);
    }
    expect((await call(worker, `/api/search?q=${"a".repeat(100)}`)).status).toBe(200);
  });

  it("counts the length in characters after trimming", async () => {
    expect((await call(worker, `/api/search?q=${encodeURIComponent(`  ${"é".repeat(100)}  `)}`)).status).toBe(200);
    expect((await call(worker, `/api/search?q=${encodeURIComponent("é".repeat(101))}`)).status).toBe(400);
  });
});

describe("GET /api/arrivals", () => {
  const ids = async (year: string) => (await jsonOf(await call(worker, `/api/arrivals?year=${year}`))).records.map((r: Json) => r.id);

  it("lists Listable records whose free-on date is January 1 of the year", async () => {
    expect(await ids("2027")).toEqual(["ar-c-1"]);
    expect(await ids("2028")).toEqual(["ar-e-1"]);
    expect(await ids("2026")).toEqual([...CLEARED]);
    expect(await ids("2030")).toEqual([]);
  });

  it("answers 400 unless year is a whole number from 1800 to 2100", async () => {
    for (const year of ["", "abc", "1799", "2101", "2027.5", "-2027", "20270", "+2027", " 2027"]) {
      expect((await call(worker, `/api/arrivals?year=${encodeURIComponent(year)}`)).status, year).toBe(400);
    }
    expect((await call(worker, "/api/arrivals")).status).toBe(400);
    expect((await call(worker, "/api/arrivals?year=1800")).status).toBe(200);
    expect((await call(worker, "/api/arrivals?year=2100")).status).toBe(200);
  });
});

describe("methods and unknown paths", () => {
  it("answers 405 with Allow: GET and no-store for any other method on /api/*", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
      for (const path of ["/api/crates", "/api/records/cl-a-1", "/api/records/hd-p-1", "/api/nothing"]) {
        const res = await call(worker, path, { method });
        expect(res.status, `${method} ${path}`).toBe(405);
        expect(res.headers.get("allow")).toBe("GET");
        expect(res.headers.get("cache-control")).toBe("no-store");
      }
    }
  });

  it("answers an unknown /api path with the Refusal", async () => {
    for (const path of ["/api", "/api/", "/api/nothing", "/api/records", "/api/records/cl-a-1/stems", "/api/crates/blues/x/y"]) {
      await expectRefusal(await call(worker, path));
    }
  });

  it("answers every /mcp sub-path with the Refusal (the endpoint itself is tested in mcp.test.ts)", async () => {
    for (const method of ["GET", "POST", "PUT", "DELETE"]) {
      for (const path of ["/mcp/", "/mcp/tools"]) {
        await expectRefusal(await call(worker, path, { method }));
      }
    }
    await expectRefusal(await call(worker, "/mcp/tools", { method: "HEAD" }), "HEAD");
  });

  it("hands every other path to the static assets", async () => {
    const fetchAsset = vi.fn(async () => new Response("<html>placeholder</html>", { status: 200 }));
    const res = await call(worker, "/some/page", undefined, envWith({ ASSETS: { fetch: fetchAsset } as unknown as Fetcher }));
    expect(fetchAsset).toHaveBeenCalledTimes(1);
    expect(await res.text()).toBe("<html>placeholder</html>");
  });
});

describe("failing closed", () => {
  it("answers the Refusal when D1 fails", async () => {
    const broken = envWith({ DB: brokenDb });
    for (const path of ["/api/crates", "/api/crates/blues", "/api/records/cl-a-1", "/api/search?q=alpha", "/api/arrivals?year=2026"]) {
      await expectRefusal(await call(worker, path, undefined, broken));
    }
  });

  it("answers the Refusal when the clock gives nothing usable", async () => {
    const noClock = makeWorker({ now: () => Number.NaN });
    for (const path of ["/api/crates", "/api/crates/blues", "/api/records/cl-a-1", "/api/search?q=alpha", "/api/arrivals?year=2026"]) {
      await expectRefusal(await call(noClock, path));
    }
  });

  it("sends the same headers on every successful JSON response", async () => {
    const res = await call(worker, "/api/crates");
    expect(headersOf(res)).toMatchObject({ "cache-control": "no-store", "x-content-type-options": "nosniff" });
  });
});

describe("GET /api/records/:id tempoBpm", () => {
  const setTempo = (sideId: string, kind: string, json: string | null) =>
    db.run("UPDATE stems SET tempo_map_json = ? WHERE side_id = ? AND kind = ?", [json, sideId, kind]);
  const bytesOf = async (path: string) => {
    const res = await call(worker, path);
    return { status: res.status, headers: headersOf(res), body: await res.text() };
  };

  it("lists tempoBpm on the stem that has a seeded map and on no other", async () => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await seedStem({ sideId: "cl-a-1", kind: "band", format: "mp3", bytes: countingBytes(10) });
    await setTempo("cl-a-1", "voice", JSON.stringify({ medianBpm: 88.2 }));
    const body = await jsonOf(await call(worker, "/api/records/cl-a-1"));
    const byKind = Object.fromEntries(body.stems.map((s: Json) => [s.kind, s]));
    expect(byKind["voice"].tempoBpm).toBe(88.2);
    expect(byKind["band"]).not.toHaveProperty("tempoBpm");
  });

  it("leaves an arriving record and a refusal byte-identical to a record with no tempo data", async () => {
    await seedStem({ sideId: "ar-c-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    await seedStem({ sideId: "hd-p-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    const arrivingBefore = await bytesOf("/api/records/ar-c-1");
    const hiddenBefore = await bytesOf("/api/records/hd-p-1");
    await setTempo("ar-c-1", "voice", JSON.stringify({ medianBpm: 90 }));
    await setTempo("hd-p-1", "voice", JSON.stringify({ medianBpm: 90 }));
    expect(await bytesOf("/api/records/ar-c-1")).toEqual(arrivingBefore);
    expect(arrivingBefore.body).not.toContain("tempoBpm");
    const hiddenAfter = await bytesOf("/api/records/hd-p-1");
    expect(hiddenAfter).toEqual(hiddenBefore);
    await expectRefusal(await call(worker, "/api/records/hd-p-1"));
    // And it matches the refusal for an unknown id.
    expect(hiddenAfter).toEqual(await bytesOf("/api/records/no-such-side"));
  });

  it("answers 200 with no tempoBpm when the map is corrupt", async () => {
    await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes: countingBytes(10) });
    for (const bad of ["not json", "[]", "", '{"medianBpm":0}', '{"medianBpm":"x"}']) {
      await setTempo("cl-a-1", "voice", bad);
      const res = await call(worker, "/api/records/cl-a-1");
      expect(res.status).toBe(200);
      const body = await jsonOf(res);
      expect(body.stems).toHaveLength(1);
      expect(body.stems[0]).not.toHaveProperty("tempoBpm");
    }
  });
});
