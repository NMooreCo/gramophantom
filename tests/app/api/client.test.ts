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

/** A fetcher that records each call's path and init, and never answers until its signal aborts. */
function hanging(): { fetcher: Fetcher; calls: number } {
  const state = { calls: 0 };
  const fetcher: Fetcher = (_input, init) => {
    state.calls += 1;
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    });
  };
  return {
    fetcher,
    get calls() {
      return state.calls;
    },
  };
}

const detailBase = {
  ...cleared,
  sleeve: { title: "A Tune", performers: "The Band", personnel: ["A. Player"], year: 1925, label: null, catalogNumber: null, recorded: null, crate: "hot-jazz" },
  credit: "The Band, 1925",
  archiveCredit: { text: "DHAR, UCSB Library", url: "https://adp.library.ucsb.edu/" },
};
const stemBase = { kind: "voice", format: "wav", bytes: 10, url: "/audio/d1-a/voice.wav" };

describe("api.search", () => {
  it("asks /api/search with the encoded query and parses the records", async () => {
    const { fetcher, paths } = fake(() => jsonResponse({ query: "hot & jazz", records: [cleared, arriving] }));
    const result = await createApi(fetcher).search("hot & jazz");
    expect(paths).toEqual(["/api/search?q=hot%20%26%20jazz"]);
    expect(result.query).toBe("hot & jazz");
    expect(result.records).toEqual([cleared, arriving]);
  });

  it("sends the query it is given, so a trimmed query stays trimmed", async () => {
    const { fetcher, paths } = fake(() => jsonResponse({ query: "blues", records: [] }));
    await createApi(fetcher).search("blues");
    expect(paths).toEqual(["/api/search?q=blues"]);
  });
});

describe("api.provenance", () => {
  it("sends us=confirmed with accept text/plain and returns the body byte for byte", async () => {
    const text = "Provenance\r\n  The Band – “A Tune”  \n\n\tend ✓\n";
    const seen: { path: string; accept: string | null }[] = [];
    const fetcher: Fetcher = async (input, init) => {
      seen.push({ path: input, accept: new Headers(init?.headers).get("accept") });
      return new Response(text, { status: 200, headers: { "content-type": "text/plain" } });
    };
    const out = await createApi(fetcher).provenance("d1-a");
    expect(out).toBe(text);
    expect(seen).toEqual([{ path: "/api/records/d1-a/provenance?us=confirmed", accept: "text/plain" }]);
  });

  it("raises a status error for a non-2xx answer", async () => {
    const { fetcher } = fake(() => new Response("no", { status: 403 }));
    await expect(createApi(fetcher).provenance("d1-a")).rejects.toMatchObject({ kind: "status", status: 403 });
  });
});

describe("api.record stems and rights", () => {
  it("keeps a valid tempoBpm and drops 0, -1, a string and Infinity", async () => {
    const stems = [
      { ...stemBase, kind: "voice", tempoBpm: 88.2 },
      { ...stemBase, kind: "band", tempoBpm: 0 },
      { ...stemBase, kind: "bass", tempoBpm: -1 },
      { ...stemBase, kind: "drums", tempoBpm: "x" },
      { ...stemBase, kind: "piano", tempoBpm: Infinity }, // JSON turns this into null
      { ...stemBase, kind: "banjo" },
    ];
    const { fetcher } = fake(() => jsonResponse({ ...detailBase, stems }));
    const detail = await createApi(fetcher).record("d1-a");
    expect(detail.stems?.map((s) => s.tempoBpm)).toEqual([88.2, undefined, undefined, undefined, undefined, undefined]);
    for (const s of detail.stems?.slice(1) ?? []) expect("tempoBpm" in s).toBe(false);
  });

  it("parses rights when present and leaves it absent otherwise", async () => {
    const rights = {
      rule: { recording: "Recording rule text", song: "Song rule text" },
      freeOn: "2026-01-01",
      reason: "Both free.",
      evaluatedOn: "2026-03-01",
    };
    const withRights = fake(() => jsonResponse({ ...detailBase, rights }));
    expect((await createApi(withRights.fetcher).record("d1-a")).rights).toEqual(rights);
    const without = fake(() => jsonResponse(detailBase));
    expect((await createApi(without.fetcher).record("d1-a")).rights).toBeUndefined();
  });

  it("rejects a stem whose url is outside /audio/", async () => {
    const { fetcher } = fake(() => jsonResponse({ ...detailBase, stems: [{ ...stemBase, url: "https://example.com/a.wav" }] }));
    await expect(createApi(fetcher).record("d1-a")).rejects.toMatchObject({ kind: "shape" });
  });
});

describe("timeouts and aborts", () => {
  it("turns a timer abort into a network error", async () => {
    const { fetcher } = hanging();
    await expect(createApi(fetcher, { timeoutMs: 10 }).crates()).rejects.toMatchObject({ kind: "network" });
  });

  it("does not turn a caller abort into a network error", async () => {
    const { fetcher } = hanging();
    const controller = new AbortController();
    const pending = createApi(fetcher, { timeoutMs: 5_000 }).crates(controller.signal).catch((e: unknown) => e);
    controller.abort();
    const err = await pending;
    expect(err).not.toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ name: "AbortError" });
  });
});

describe("api.file", () => {
  it("refuses a path outside /audio/ without fetching", async () => {
    const { fetcher, paths } = fake(() => new Response("x"));
    const api = createApi(fetcher);
    for (const url of ["/api/records/x", "//evil.example/audio/a.wav", "https://example.com/audio/a.wav", ""]) {
      await expect(api.file(url)).rejects.toMatchObject({ kind: "shape" });
    }
    expect(paths).toEqual([]);
  });

  it("returns the bytes of an /audio/ file as a Blob", async () => {
    const { fetcher, paths } = fake(() => new Response(new Uint8Array([1, 2, 3])));
    const blob = await createApi(fetcher).file("/audio/d1-a/voice.wav");
    expect(paths).toEqual(["/audio/d1-a/voice.wav"]);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });
});

describe("a 404", () => {
  it("is final: exactly one fetch call", async () => {
    const { fetcher, paths } = fake(() => jsonResponse({ error: "missing" }, 404));
    const api = createApi(fetcher);
    await expect(api.record("nope")).rejects.toMatchObject({ kind: "status", status: 404 });
    expect(paths).toEqual(["/api/records/nope"]);
  });
});
