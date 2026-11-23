import { describe, expect, it } from "vitest";
import { createApi } from "../../../src/app/api/client.js";
import type { Fetcher } from "../../../src/app/api/client.js";

function fake(body: unknown, status = 200): { fetcher: Fetcher; paths: string[] } {
  const paths: string[] = [];
  const fetcher: Fetcher = async (input) => {
    paths.push(input);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { fetcher, paths };
}

const sleeve = {
  title: "A Tune",
  performers: "The Band",
  personnel: ["A. Player, cornet", "B. Player, piano"],
  year: 1925,
  label: "Some Label",
  catalogNumber: "1234",
  recorded: "1925-03-02",
  crate: "hot-jazz",
};

const base = {
  id: "d1-a",
  artist: "The Band",
  title: "A Tune",
  year: 1925,
  style: "Hot Jazz",
  status: "cleared",
  sleeve,
  credit: "The Band, 1925",
  archiveCredit: { text: "UCSB Library, Discography of American Historical Recordings", url: "https://adp.library.ucsb.edu/x" },
  // Blocks the turntable does not read; they must not matter.
  evidence: { issue: {}, song: {} },
  rights: { rule: {}, freeOn: null, reason: "x", evaluatedOn: "2026-11-21" },
};

describe("api.record", () => {
  it("reads /api/records/:id and leaves absent optional keys absent", async () => {
    const { fetcher, paths } = fake(base);
    const record = await createApi(fetcher).record("d1-a");
    expect(paths).toEqual(["/api/records/d1-a"]);
    expect(record.sleeve.personnel).toEqual(["A. Player, cornet", "B. Player, piano"]);
    expect(record.credit).toBe("The Band, 1925");
    expect("bio" in record).toBe(false);
    expect("stems" in record).toBe(false);
    expect("contentNote" in record).toBe(false);
  });

  it("keeps the bio, the content note and the stems when present", async () => {
    const stems = [{ kind: "original", format: "mp3", bytes: 10, url: "/audio/d1-a/original?format=mp3" }];
    const { fetcher } = fake({ ...base, contentNote: "A note.", bio: { text: "Two sentences.", sources: ["https://example.org/a"] }, stems });
    const record = await createApi(fetcher).record("d1-a");
    expect(record.contentNote).toBe("A note.");
    expect(record.bio).toEqual({ text: "Two sentences.", sources: ["https://example.org/a"] });
    expect(record.stems).toEqual(stems);
  });

  it("reads an arriving record with its arrival date and no stems", async () => {
    const { fetcher } = fake({ ...base, status: "arriving", freeOn: "2027-01-01" });
    const record = await createApi(fetcher).record("d1-a");
    expect(record.status).toBe("arriving");
    expect(record.freeOn).toBe("2027-01-01");
    expect(record.stems).toBeUndefined();
  });

  it("encodes the id in the path", async () => {
    const { fetcher, paths } = fake(base);
    await createApi(fetcher).record("a/b c");
    expect(paths).toEqual(["/api/records/a%2Fb%20c"]);
  });

  it("refuses a stem whose url leaves /audio/", async () => {
    for (const url of ["https://evil.example/a.mp3", "//evil.example/a.mp3", "/api/x"]) {
      const { fetcher } = fake({ ...base, stems: [{ kind: "original", format: "mp3", bytes: 1, url }] });
      await expect(createApi(fetcher).record("d1-a")).rejects.toMatchObject({ kind: "shape" });
    }
  });

  it("rejects a record with no sleeve, and a 404", async () => {
    const { sleeve: _drop, ...noSleeve } = base;
    await expect(createApi(fake(noSleeve).fetcher).record("d1-a")).rejects.toMatchObject({ kind: "shape" });
    await expect(createApi(fake({}, 404).fetcher).record("d1-a")).rejects.toMatchObject({ kind: "status", status: 404 });
  });
});

describe("api.record withheld, beats and loopPoints", () => {
  const stem = { kind: "voice", format: "mp3", bytes: 10, url: "/audio/d1-a/voice?format=mp3" };
  const read = (body: unknown) => createApi(fake(body).fetcher).record("d1-a");

  it("accepts a record with none of the new fields", async () => {
    const record = await read({ ...base, stems: [stem] });
    expect(record.withheld).toBeUndefined();
    expect("withheld" in record).toBe(false);
    expect(record.stems?.[0]).toEqual(stem);
    expect("beats" in (record.stems?.[0] ?? {})).toBe(false);
    expect("loopPoints" in (record.stems?.[0] ?? {})).toBe(false);
  });

  it("reads a valid withheld list, beats and loop points", async () => {
    const beats = [0, 0.5, 1];
    const loopPoints = [{ startSec: 0, endSec: 2 }];
    const record = await read({
      ...base,
      stems: [{ ...stem, beats, loopPoints }],
      withheld: [{ kind: "band" }, { kind: "instrument-cornet" }],
    });
    expect(record.withheld).toEqual([{ kind: "band" }, { kind: "instrument-cornet" }]);
    expect(record.stems?.[0]?.beats).toEqual(beats);
    expect(record.stems?.[0]?.loopPoints).toEqual(loopPoints);
  });

  it("refuses the whole record when a withheld entry has an extra key, a bad kind or is not an object", async () => {
    const bad: unknown[] = [
      [{ kind: "band", url: "/audio/d1-a/band" }],
      [{ kind: "band", bytes: 1 }],
      [{}],
      [{ kind: "original" }],
      [{ kind: "instrument-" }],
      [{ kind: "drums" }],
      [{ kind: 3 }],
      ["band"],
      [null],
    ];
    for (const withheld of bad) {
      await expect(read({ ...base, stems: [stem], withheld })).rejects.toMatchObject({ kind: "shape" });
    }
  });

  it("refuses the whole record when withheld is not an array", async () => {
    for (const withheld of [{ kind: "band" }, "band", 1, null]) {
      await expect(read({ ...base, stems: [stem], withheld })).rejects.toMatchObject({ kind: "shape" });
    }
  });

  it("refuses the whole record when a present beats has the wrong shape", async () => {
    const bad: unknown[] = [[], [1], [0, "1"], [0, 1, 1], [1, 0.5], [-1, 1], [0, Number.NaN], "0,1", {}, null,
      Array.from({ length: 20_001 }, (_, i) => i)];
    for (const beats of bad) {
      await expect(read({ ...base, stems: [{ ...stem, beats }] })).rejects.toMatchObject({ kind: "shape" });
    }
  });

  it("refuses the whole record when a present loopPoints has the wrong shape", async () => {
    const bad: unknown[] = [
      [],
      {},
      null,
      "x",
      [[0, 1]],
      [{ startSec: 0 }],
      [{ startSec: "0", endSec: 1 }],
      [{ startSec: -1, endSec: 1 }],
      [{ startSec: 1, endSec: 1 }],
      [{ startSec: 2, endSec: 1 }],
      Array.from({ length: 17 }, (_, i) => ({ startSec: i, endSec: i + 1 })),
    ];
    for (const loopPoints of bad) {
      await expect(read({ ...base, stems: [{ ...stem, loopPoints }] })).rejects.toMatchObject({ kind: "shape" });
    }
  });
});
