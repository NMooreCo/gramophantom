// The /mcp server, called through the real route against local D1 (workerd project).
// P7: hidden, pending, withdrawn, locked and arriving records never appear in any tool.
// check_public_domain is compared with src/rights (imported read-only).

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import defaultPolicy from "../../src/catalog/policy.js";
import type { Policy } from "../../src/catalog/policy.js";
import { evaluate } from "../../src/rights/index.js";
import type { GateInput } from "../../src/rights/index.js";
import { resetStorage } from "../catalog/helpers.js";
import { brokenDb, envWith, makeWorker, expectRefusal, call } from "./harness.js";
import { CLEARED, HIDDEN, ISSUE_NOTE, SONG_NOTE, seedShop } from "./shop.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const worker = makeWorker();
const high = <T>(value: T) => ({ value, confidence: "high" as const });
const medium = <T>(value: T) => ({ value, confidence: "medium" as const });

let nextId = 1;

/** One JSON-RPC call to /mcp. The response is JSON or a single SSE event. */
async function rpc(
  method: string,
  params: Json = {},
  opts: { worker?: ReturnType<typeof makeWorker>; env?: Env; url?: string } = {},
): Promise<{ status: number; body: Json }> {
  const w = opts.worker ?? worker;
  const res = await w.fetch(
    new Request(opts.url ?? "https://gramophantom.com/mcp", {
      method: "POST",
      // The handler checks the Host header; a real request carries one.
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        host: new URL(opts.url ?? "https://gramophantom.com/mcp").host,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    }),
    opts.env ?? env,
  );
  const raw = await res.text();
  const dataLine = raw.split("\n").find((l) => l.startsWith("data:"));
  const body = raw.trim() === "" ? null : JSON.parse(dataLine !== undefined ? dataLine.slice(5) : raw);
  return { status: res.status, body };
}

async function callTool(name: string, args: Json, opts: Parameters<typeof rpc>[2] = {}) {
  const { body } = await rpc("tools/call", { name, arguments: args }, opts);
  const result = body.result;
  const text: string = result.content[0].text;
  let parsed: Json = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Plain-text answers (the "no such record" answer, input errors) stay as text.
  }
  return { isError: result.isError === true, text, json: parsed };
}

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await seedShop();
});

describe("the MCP endpoint", () => {
  it("answers initialize with the server name and the tools capability", async () => {
    const { status, body } = await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(status).toBe(200);
    expect(body.result.serverInfo.name).toBe("gramophantom");
    expect(body.result.capabilities.tools).toBeDefined();
  });

  it("lists exactly the four tools, all read-only", async () => {
    const { body } = await rpc("tools/list");
    const tools = body.result.tools as Json[];
    expect(tools.map((t) => t.name).sort()).toEqual([
      "check_public_domain",
      "get_rights_evidence",
      "list_newly_free",
      "search_recordings",
    ]);
    for (const t of tools) expect(t.annotations.readOnlyHint).toBe(true);
  });

  it("answers sub-paths with the Refusal and rejects a foreign Host", async () => {
    await expectRefusal(await call(worker, "/mcp/tools", { method: "POST" }));
    const foreign = await rpc("tools/list", {}, { url: "https://evil.example/mcp" });
    expect(foreign.status).toBeGreaterThanOrEqual(400);
  });
});

describe("search_recordings", () => {
  it("finds a cleared record by title, performers and players, ignoring case", async () => {
    for (const query of ["alpha blues", "ALPHA BAND", "ben reed"]) {
      const { json } = await callTool("search_recordings", { query });
      expect(json.records).toEqual([
        { id: "cl-a-1", artist: "Alpha Band", title: "Alpha Blues", year: 1925, style: "Blues", status: "cleared" },
      ]);
    }
  });

  it("P7: never returns a hidden, pending, withdrawn, locked or arriving record", async () => {
    const queries = [
      "Hidden Pending", "Pending Players", "Hidden Serious", "Serious Players", "Withdrawn", "Unknown Year",
      "Mystery Band", "Foreign", "Gamma", "Gamma Orchestra", "Epsilon", "Epsilon Fiddlers",
    ];
    for (const query of queries) {
      const { isError, json, text } = await callTool("search_recordings", { query });
      expect(isError, query).toBe(false);
      expect(json.records, query).toEqual([]);
      for (const id of [...HIDDEN, "ar-c-1", "ar-e-1"]) expect(text).not.toContain(id);
    }
    // A broad query returns only the cleared records.
    const { json } = await callTool("search_recordings", { query: "e" });
    for (const r of json.records) expect(CLEARED).toContain(r.id);
  });

  it("rejects an empty or over-long query", async () => {
    expect((await callTool("search_recordings", { query: "  " })).isError).toBe(true);
    expect((await callTool("search_recordings", { query: "x".repeat(101) })).isError).toBe(true);
  });
});

describe("get_rights_evidence", () => {
  it("returns the gate result and every piece of evidence for a cleared record", async () => {
    const { isError, json } = await callTool("get_rights_evidence", { id: "cl-a-1" });
    expect(isError).toBe(false);
    expect(json.gate.status).toBe("cleared");
    expect(json.gate.provenance.catalogNumber).toBe("Cat 1");
    expect(json.evaluatedOn).toBe("2026-11-20");
    expect(json.facts.issueYear).toEqual(high(1925));
    expect(json.evidence.issue.items).toEqual([
      { url: "https://example.org/issue", quote: "Jan 1925 supplement", kind: "supplement" },
    ]);
    expect(json.evidence.issue.notes).toBe(ISSUE_NOTE);
    expect(json.evidence.song.items).toEqual([
      { url: "https://example.org/song", quote: "Words and music by A. Composer", kind: "label" },
    ]);
    expect(json.evidence.song.notes).toBe(SONG_NOTE);
    expect(json.performers).toBe("Alpha Band");
    expect(json.archiveCredit.text).toContain("Discography of American Historical Recordings");
  });

  it("shows a mild record's content note", async () => {
    const { json } = await callTool("get_rights_evidence", { id: "cl-b-1" });
    expect(json.contentNote).toBeTruthy();
  });

  it("P7: gives the same answer for a hidden, pending, withdrawn, locked, arriving or unknown record", async () => {
    const unknown = await callTool("get_rights_evidence", { id: "no-such-record" });
    expect(unknown.isError).toBe(true);
    for (const id of [...HIDDEN, "ar-c-1", "ar-e-1"]) {
      const got = await callTool("get_rights_evidence", { id });
      expect(got, id).toEqual(unknown);
    }
  });

  it("rejects an id that does not have the id shape", async () => {
    expect((await callTool("get_rights_evidence", { id: "../x" })).isError).toBe(true);
  });
});

describe("list_newly_free", () => {
  it("lists the records that became free on January 1 of the year", async () => {
    const { json } = await callTool("list_newly_free", { year: 2026 });
    expect(json.records.map((r: Json) => r.id)).toEqual([...CLEARED]);
    for (const r of json.records) expect(r.status).toBe("cleared");
  });

  it("P7: lists nothing for a year whose records are still arriving, and never a hidden one", async () => {
    for (const year of [2027, 2028, 1925, 2030]) {
      const { json, text } = await callTool("list_newly_free", { year });
      expect(json.records, String(year)).toEqual([]);
      for (const id of [...HIDDEN, "ar-c-1", "ar-e-1"]) expect(text).not.toContain(id);
    }
  });

  it("rejects a year that is not a whole number in range", async () => {
    expect((await callTool("list_newly_free", { year: 2026.5 })).isError).toBe(true);
    expect((await callTool("list_newly_free", { year: 99999 })).isError).toBe(true);
  });
});

describe("every catalog tool goes through the Policy", () => {
  // A stand-in Policy that lists and clears nothing.
  const closed: Policy = {
    ...defaultPolicy,
    assessDisc(disc, date) {
      const real = defaultPolicy.assessDisc(disc, date);
      return {
        ...real,
        sides: real.sides.map((s) => ({ ...s, visibility: { allow: false, reason: "withdrawn" as const }, listing: { allow: false, reason: "withdrawn" as const } })),
      };
    },
    decideProvenance: () => ({ allow: false, reason: "withdrawn" }),
  };

  it("shows nothing when the Policy refuses everything", async () => {
    const shut = makeWorker({ policy: closed });
    expect((await callTool("search_recordings", { query: "alpha" }, { worker: shut })).json.records).toEqual([]);
    expect((await callTool("list_newly_free", { year: 2026 }, { worker: shut })).json.records).toEqual([]);
    expect((await callTool("get_rights_evidence", { id: "cl-a-1" }, { worker: shut })).isError).toBe(true);
  });

  it("fails closed when D1 is down", async () => {
    const down = envWith({ DB: brokenDb });
    for (const [name, args] of [
      ["search_recordings", { query: "alpha" }],
      ["list_newly_free", { year: 2026 }],
      ["get_rights_evidence", { id: "cl-a-1" }],
    ] as const) {
      const got = await callTool(name, args, { env: down });
      expect(got.isError, name).toBe(true);
      expect(got.text, name).toBe("No such record.");
    }
  });
});

describe("check_public_domain", () => {
  const clearedFacts: GateInput = {
    recording: { issueYear: high(1925), catalogNumber: "Cat 1", sourceUrl: high("https://example.org/a"), isUSIssue: high(true) },
    song: { rightsYear: high(1900), isTraditional: high(false), versionRegistration: high(null) },
  };

  const cases: { name: string; facts: GateInput; date: string; status: "cleared" | "locked"; lockReason?: string }[] = [
    { name: "a 1925 recording of a 1900 song, late 2026", facts: clearedFacts, date: "2026-11-20", status: "cleared" },
    {
      name: "the same facts on December 31, 2025, the day before the term ends",
      facts: clearedFacts,
      date: "2025-12-31",
      status: "locked",
      lockReason: "recording-term-running",
    },
    {
      name: "a 1926 recording on January 1, 2027 (the boundary)",
      facts: { ...clearedFacts, recording: { ...clearedFacts.recording, issueYear: high(1926) } },
      date: "2027-01-01",
      status: "cleared",
    },
    {
      name: "a 1926 recording in November 2026",
      facts: { ...clearedFacts, recording: { ...clearedFacts.recording, issueYear: high(1926) } },
      date: "2026-11-20",
      status: "locked",
      lockReason: "recording-term-running",
    },
    {
      name: "an issue year at medium confidence",
      facts: { ...clearedFacts, recording: { ...clearedFacts.recording, issueYear: medium(1925) } },
      date: "2026-11-20",
      status: "locked",
      lockReason: "uncertain",
    },
    {
      name: "a song from 1931",
      facts: { ...clearedFacts, song: { ...clearedFacts.song, rightsYear: high(1931) } },
      date: "2026-11-20",
      status: "locked",
      lockReason: "song-term-running",
    },
    {
      name: "a foreign issue",
      facts: { ...clearedFacts, recording: { ...clearedFacts.recording, isUSIssue: high(false) } },
      date: "2026-11-20",
      status: "locked",
      lockReason: "foreign",
    },
    {
      name: "a 1950 recording",
      facts: { ...clearedFacts, recording: { ...clearedFacts.recording, issueYear: high(1950) } },
      date: "2026-11-20",
      status: "locked",
      lockReason: "out-of-scope",
    },
  ];

  for (const c of cases) {
    it(`matches src/rights for ${c.name}`, async () => {
      const [y, m, d] = c.date.split("-").map(Number) as [number, number, number];
      const direct = evaluate(c.facts, { year: y, month: m, day: d });
      const { isError, json } = await callTool("check_public_domain", { facts: c.facts, date: c.date });
      expect(isError).toBe(false);
      expect(json.result).toEqual(JSON.parse(JSON.stringify(direct)));
      // Pinned by hand, so the test does not only compare the gate with itself.
      expect(json.result.status).toBe(c.status);
      expect(json.result.lockReason).toBe(c.lockReason);
      expect(json.date).toBe(c.date);
    });
  }

  it("locks when every fact is missing, whether null or left out", async () => {
    const allNull: GateInput = {
      recording: { issueYear: null, catalogNumber: null, sourceUrl: null, isUSIssue: null },
      song: { rightsYear: null, isTraditional: null, versionRegistration: null },
    };
    const date = { year: 2026, month: 11, day: 20 };
    const direct = JSON.parse(JSON.stringify(evaluate(allNull, date)));
    const a = await callTool("check_public_domain", { facts: allNull, date: "2026-11-20" });
    const b = await callTool("check_public_domain", { facts: { recording: {}, song: {} }, date: "2026-11-20" });
    expect(a.json.result).toEqual(direct);
    expect(b.json.result).toEqual(direct);
    expect(direct.status).toBe("locked");
  });

  it("returns an error for a date that is not a real day", async () => {
    for (const date of ["2026-02-30", "2026-13-01", "tomorrow", "2026-1-1", ""]) {
      const got = await callTool("check_public_domain", { facts: clearedFacts, date });
      expect(got.isError, date).toBe(true);
    }
  });

  it("rejects facts with an unknown key or a bad confidence", async () => {
    const typo = { ...clearedFacts, recording: { ...clearedFacts.recording, issueyear: high(1925) } };
    expect((await callTool("check_public_domain", { facts: typo, date: "2026-11-20" })).isError).toBe(true);
    const bad = { ...clearedFacts, recording: { ...clearedFacts.recording, issueYear: { value: 1925, confidence: "sure" } } };
    expect((await callTool("check_public_domain", { facts: bad, date: "2026-11-20" })).isError).toBe(true);
  });

  it("does not read the catalog, so it works with D1 down", async () => {
    const got = await callTool("check_public_domain", { facts: clearedFacts, date: "2026-11-20" }, { env: envWith({ DB: brokenDb }) });
    expect(got.json.result.status).toBe("cleared");
  });
});
