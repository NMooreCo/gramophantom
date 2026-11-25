import { describe, expect, it } from "vitest";
import { createApi } from "../../../src/app/api/client.js";
import type { Fetcher } from "../../../src/app/api/client.js";

function fake(body: unknown): Fetcher {
  return async () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

const base = {
  id: "d1-a",
  artist: "The Band",
  title: "A Tune",
  year: 1925,
  style: "Hot Jazz",
  status: "cleared",
  sleeve: {
    title: "A Tune",
    performers: "The Band",
    personnel: [],
    year: 1925,
    label: null,
    catalogNumber: null,
    recorded: null,
    crate: "hot-jazz",
  },
  credit: "The Band, 1925",
  archiveCredit: { text: "UCSB Library, Discography of American Historical Recordings", url: "https://adp.library.ucsb.edu/x" },
};

const stem = { kind: "voice", format: "mp3", bytes: 10, url: "/audio/d1-a/voice?format=mp3" };
const read = (s: Record<string, unknown>) => createApi(fake({ ...base, stems: [s] })).record("d1-a");

describe("api.record musicalKey", () => {
  it("accepts a stem with no musicalKey and leaves it absent", async () => {
    const record = await read(stem);
    expect(record.stems?.[0]).not.toHaveProperty("musicalKey");
  });

  it("keeps a valid musicalKey", async () => {
    const record = await read({ ...stem, musicalKey: "C minor -18c" });
    expect(record.stems?.[0]?.musicalKey).toBe("C minor -18c");
  });

  it.each([
    ["a flat", "Bb major +5c"],
    ["cents 99", "C major +99c"],
    ["a wrong mode", "C dorian +5c"],
    ["a number", 5],
    ["null", null],
    ["an empty string", ""],
  ])("refuses the answer when musicalKey is %s", async (_label, musicalKey) => {
    await expect(read({ ...stem, musicalKey })).rejects.toMatchObject({ kind: "shape" });
  });
});
