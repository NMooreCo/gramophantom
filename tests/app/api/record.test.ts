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
