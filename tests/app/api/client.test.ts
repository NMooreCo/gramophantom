import { describe, expect, it } from "vitest";
import { ApiError, createApi } from "../../../src/app/api/client.js";
import type { Fetcher } from "../../../src/app/api/client.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** A fetcher that records the paths it is asked for and answers from a fixed reply. */
function fake(reply: () => Response): { fetcher: Fetcher; paths: string[] } {
  const paths: string[] = [];
  const fetcher: Fetcher = async (input) => {
    paths.push(input);
    return reply();
  };
  return { fetcher, paths };
}

const cleared = { id: "d1-a", artist: "The Band", title: "A Tune", year: 1925, style: "Hot Jazz", status: "cleared" };
const arriving = { id: "d2-a", artist: "Another Band", title: "Later", year: 1926, style: "Blues", status: "arriving", freeOn: "2027-01-01" };

describe("api.crates", () => {
  it("reads the crate list from /api/crates", async () => {
    const { fetcher, paths } = fake(() => jsonResponse({ crates: [{ crate: "blues", name: "Blues", count: 7 }] }));
    const crates = await createApi(fetcher).crates();
    expect(paths).toEqual(["/api/crates"]);
    expect(crates).toEqual([{ crate: "blues", name: "Blues", count: 7 }]);
  });

  it("rejects a crate entry with a missing field", async () => {
    const { fetcher } = fake(() => jsonResponse({ crates: [{ crate: "blues", name: "Blues" }] }));
    await expect(createApi(fetcher).crates()).rejects.toMatchObject({ kind: "shape" });
  });
});

describe("api.crate", () => {
  it("reads one crate and keeps freeOn and contentNote", async () => {
    const withNote = { ...cleared, id: "d1-b", contentNote: "Dated humour at 1:10." };
    const { fetcher, paths } = fake(() => jsonResponse({ crate: "hot-jazz", name: "Hot Jazz", records: [cleared, arriving, withNote] }));
    const result = await createApi(fetcher).crate("hot-jazz");
    expect(paths).toEqual(["/api/crates/hot-jazz"]);
    expect(result.name).toBe("Hot Jazz");
    expect(result.records[0]).toEqual(cleared);
    expect(result.records[1]?.freeOn).toBe("2027-01-01");
    expect(result.records[2]?.contentNote).toBe("Dated humour at 1:10.");
  });

  it("encodes the crate name in the path", async () => {
    const { fetcher, paths } = fake(() => jsonResponse({ crate: "x", name: "X", records: [] }));
    await createApi(fetcher).crate("a/b c");
    expect(paths).toEqual(["/api/crates/a%2Fb%20c"]);
  });

  it("rejects an arriving record that has no date", async () => {
    const { freeOn: _omit, ...noDate } = arriving;
    const { fetcher } = fake(() => jsonResponse({ crate: "blues", name: "Blues", records: [noDate] }));
    await expect(createApi(fetcher).crate("blues")).rejects.toMatchObject({ kind: "shape" });
  });

  it("rejects an unknown status and a malformed date", async () => {
    const bad1 = fake(() => jsonResponse({ crate: "b", name: "B", records: [{ ...cleared, status: "locked" }] }));
    await expect(createApi(bad1.fetcher).crate("b")).rejects.toMatchObject({ kind: "shape" });
    const bad2 = fake(() => jsonResponse({ crate: "b", name: "B", records: [{ ...arriving, freeOn: "Jan 1" }] }));
    await expect(createApi(bad2.fetcher).crate("b")).rejects.toMatchObject({ kind: "shape" });
  });

  it("rejects a non-integer year", async () => {
    const { fetcher } = fake(() => jsonResponse({ crate: "b", name: "B", records: [{ ...cleared, year: "1925" }] }));
    await expect(createApi(fetcher).crate("b")).rejects.toMatchObject({ kind: "shape" });
  });
});

describe("api.arrivals", () => {
  it("asks for the year and returns the sealed records", async () => {
    const { fetcher, paths } = fake(() => jsonResponse({ year: 2027, records: [arriving] }));
    const result = await createApi(fetcher).arrivals(2027);
    expect(paths).toEqual(["/api/arrivals?year=2027"]);
    expect(result.year).toBe(2027);
    expect(result.records).toEqual([arriving]);
  });
});

describe("errors", () => {
  it("reports an HTTP failure with its status", async () => {
    const { fetcher } = fake(() => jsonResponse({ error: "no" }, 404));
    const err = await createApi(fetcher).crates().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ kind: "status", status: 404 });
  });

  it("reports a network failure", async () => {
    const fetcher: Fetcher = async () => {
      throw new TypeError("offline");
    };
    await expect(createApi(fetcher).crates()).rejects.toMatchObject({ kind: "network" });
  });

  it("lets an abort through untouched", async () => {
    const fetcher: Fetcher = async () => {
      throw new DOMException("aborted", "AbortError");
    };
    const err = await createApi(fetcher).crates().catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ name: "AbortError" });
  });

  it("reports a body that is not JSON", async () => {
    const { fetcher } = fake(() => new Response("<html>", { status: 200 }));
    await expect(createApi(fetcher).crates()).rejects.toMatchObject({ kind: "shape" });
  });
});
