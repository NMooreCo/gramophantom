// /mcp: a read-only, stateless MCP server (no accounts, no sessions).
//
// Built with createMcpHandler from the Agents SDK, which makes a fresh server for every request.
// Four tools:
//   search_recordings, get_rights_evidence, list_newly_free: read the catalog and answer only
//     what the Policy allowed. Only cleared records are ever shown: a hidden, pending, withdrawn,
//     locked or arriving record gets no entry in a list and the same "no such record" answer on a lookup.
//   check_public_domain: runs the rights gate on facts the caller supplies. It reads no catalog
//     record, so there is nothing for the Policy to decide.
// No rights or visibility rule lives in this file.

import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { calendarToText } from "../../catalog/d1-mapping.js";
import { assessedSides, search, arrivals } from "../../catalog/listing.js";
import { loadDiscs } from "../../catalog/store.js";
import { ARCHIVE_CREDIT_TEXT, ID_PATTERN } from "../../catalog/types.js";
import { evaluate } from "../../rights/index.js";
import type { CalendarDate, GateInput } from "../../rights/index.js";
import { d1SqlPort } from "../d1-store.js";
import type { WorkerDeps } from "../deps.js";
import { logRefusal, refusal } from "../response.js";
import { lookupSide, today } from "./common.js";

const SERVER_NAME = "gramophantom";
const SERVER_VERSION = "1.0.0";

/** Hosts this server answers for. Localhost is for the cf dev server. */
const ALLOWED_HOSTNAMES = ["gramophantom.com", "www.gramophantom.com", "localhost", "127.0.0.1"];

export const RIGHTS_NOTICE =
  "Public domain in the US means our reading of US law, not legal advice. Outside the US the song can still be protected.";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

// ─── Results ─────────────────────────────────────────────────────────────────

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const data = (body: unknown): ToolResult => ({ content: [{ type: "text", text: JSON.stringify(body) }] });

/** One answer for an unknown id, a hidden record, a locked one and a failed lookup. */
const NO_SUCH_RECORD: ToolResult = {
  content: [{ type: "text", text: "No such record." }],
  isError: true,
};

// ─── check_public_domain input ───────────────────────────────────────────────

const confident = <T extends z.ZodType>(value: T) =>
  z.object({ value, confidence: z.enum(["high", "medium", "low"]) }).strict();

const year = z.number().int().min(0).max(9999);
const text = z.string().max(500);

const factsSchema = z
  .object({
    recording: z
      .object({
        issueYear: confident(year).nullable().optional(),
        catalogNumber: text.nullable().optional(),
        sourceUrl: confident(text).nullable().optional(),
        isUSIssue: confident(z.boolean()).nullable().optional(),
      })
      .strict(),
    song: z
      .object({
        rightsYear: confident(year).nullable().optional(),
        isTraditional: confident(z.boolean()).nullable().optional(),
        versionRegistration: confident(z.object({ year }).strict().nullable()).nullable().optional(),
      })
      .strict(),
  })
  .strict();

/** A missing fact and a null fact both mean "not known", which the gate locks. */
function toGateInput(f: z.infer<typeof factsSchema>): GateInput {
  return {
    recording: {
      issueYear: f.recording.issueYear ?? null,
      catalogNumber: f.recording.catalogNumber ?? null,
      sourceUrl: f.recording.sourceUrl ?? null,
      isUSIssue: f.recording.isUSIssue ?? null,
    },
    song: {
      rightsYear: f.song.rightsYear ?? null,
      isTraditional: f.song.isTraditional ?? null,
      versionRegistration: f.song.versionRegistration ?? null,
    },
  };
}

/** `YYYY-MM-DD` that names a real calendar day, or `null`. */
export function parseDate(s: string): CalendarDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m === null) return null;
  const date = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  const probe = new Date(Date.UTC(2000, date.month - 1, date.day));
  probe.setUTCFullYear(date.year);
  const real =
    probe.getUTCFullYear() === date.year && probe.getUTCMonth() === date.month - 1 && probe.getUTCDate() === date.day;
  return real ? date : null;
}

// ─── The server ──────────────────────────────────────────────────────────────

function createServer(env: Env, deps: WorkerDeps): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  /** Every cleared, visible side the Policy lists, as list items. Failures give `null`. */
  async function clearedSides(): Promise<ReturnType<typeof assessedSides> | null> {
    const date = today(deps);
    if (date === null) return null;
    const discs = await loadDiscs(d1SqlPort(env.DB));
    return assessedSides(discs, date, deps.policy);
  }

  server.registerTool(
    "search_recordings",
    {
      title: "Search recordings",
      description:
        "Find records in the Gramophantom shop whose title, performers or players contain the query (case-insensitive). " +
        "Only records that are public domain in the US today appear. Returns id, artist, title, issue year and crate for each.",
      inputSchema: z.object({ query: z.string().trim().min(1).max(100) }),
      annotations: READ_ONLY,
    },
    async ({ query }): Promise<ToolResult> => {
      try {
        const sides = await clearedSides();
        if (sides === null) return NO_SUCH_RECORD;
        const records = search(sides, query).filter((r) => r.status === "cleared");
        return data({ query, records, notice: RIGHTS_NOTICE });
      } catch {
        logRefusal("error", null, deps.log);
        return NO_SUCH_RECORD;
      }
    },
  );

  server.registerTool(
    "get_rights_evidence",
    {
      title: "Get rights evidence",
      description:
        "The rights gate result for one record, with every piece of evidence behind it: issue year, US issue, " +
        "song facts, source links, quotes and notes. Only a record that is public domain in the US today can be looked up.",
      inputSchema: z.object({ id: z.string().regex(ID_PATTERN) }),
      annotations: READ_ONLY,
    },
    async ({ id }): Promise<ToolResult> => {
      try {
        const date = today(deps);
        if (date === null) return NO_SUCH_RECORD;
        const found = await lookupSide(d1SqlPort(env.DB), deps, id, date);
        if (!found.ok) {
          logRefusal(found.reason, id, deps.log);
          return NO_SUCH_RECORD;
        }
        const decision = deps.policy.decideProvenance(found.assessment);
        if (!decision.allow) {
          logRefusal(decision.reason, id, deps.log);
          return NO_SUCH_RECORD;
        }
        const { disc, side } = found;
        const { gate, rating } = decision.value;
        return data({
          id: side.id,
          title: side.title,
          performers: side.performers,
          personnel: side.personnel,
          label: disc.label,
          catalogNumber: disc.catalogNumber,
          recorded: side.recorded,
          credit: side.credit,
          archiveCredit: { text: ARCHIVE_CREDIT_TEXT, url: side.sourceUrl?.value ?? null },
          ...(rating === "mild" && side.contentNote !== null ? { contentNote: side.contentNote } : {}),
          evaluatedOn: calendarToText(date),
          gate,
          facts: {
            issueYear: disc.issueYear,
            isUSIssue: disc.isUSIssue,
            sourceUrl: side.sourceUrl,
            song: side.song,
          },
          evidence: {
            issue: { items: disc.issueEvidence, notes: disc.issueNotes, usIssueNotes: disc.usIssueNotes },
            song: { items: side.songEvidence, notes: side.songNotes },
          },
          notice: RIGHTS_NOTICE,
        });
      } catch {
        logRefusal("error", id, deps.log);
        return NO_SUCH_RECORD;
      }
    },
  );

  server.registerTool(
    "list_newly_free",
    {
      title: "List newly free records",
      description:
        "Records that became public domain in the US on January 1 of the given year. " +
        "A year that has not begun yet lists nothing.",
      inputSchema: z.object({ year: z.number().int().min(1800).max(2100) }),
      annotations: READ_ONLY,
    },
    async ({ year: wanted }): Promise<ToolResult> => {
      try {
        const sides = await clearedSides();
        if (sides === null) return NO_SUCH_RECORD;
        const records = arrivals(sides, wanted).filter((r) => r.status === "cleared");
        return data({ year: wanted, records, notice: RIGHTS_NOTICE });
      } catch {
        logRefusal("error", null, deps.log);
        return NO_SUCH_RECORD;
      }
    },
  );

  server.registerTool(
    "check_public_domain",
    {
      title: "Check public domain",
      description:
        "Runs Gramophantom's rights gate on facts you supply and returns the whole result. " +
        "facts is { recording: { issueYear, catalogNumber, sourceUrl, isUSIssue }, song: { rightsYear, isTraditional, versionRegistration } }. " +
        "Each fact except catalogNumber is { value, confidence: 'high' | 'medium' | 'low' }, or null when unknown. " +
        "Only high confidence counts. Unknown or uncertain facts lock the record. date is YYYY-MM-DD, the day to check. " +
        "US recordings only.",
      inputSchema: z.object({ facts: factsSchema, date: z.string() }),
      annotations: READ_ONLY,
    },
    async ({ facts, date }): Promise<ToolResult> => {
      const when = parseDate(date);
      if (when === null) {
        return { content: [{ type: "text", text: "date must be a real day written YYYY-MM-DD." }], isError: true };
      }
      try {
        const result = evaluate(toGateInput(facts), when);
        return data({ date, result, notice: RIGHTS_NOTICE });
      } catch {
        logRefusal("error", null, deps.log);
        return { content: [{ type: "text", text: "The gate could not evaluate those facts." }], isError: true };
      }
    },
  );

  return server;
}

export async function handleMcp(request: Request, env: Env, deps: WorkerDeps): Promise<Response> {
  const method = request.method === "HEAD" ? "HEAD" : "GET";
  // Only the endpoint itself speaks MCP. /mcp/ and anything under it is the Refusal.
  if (new URL(request.url).pathname !== "/mcp") return refusal(method);
  const handler = createMcpHandler(() => createServer(env, deps), {
    route: "/mcp",
    allowedHostnames: ALLOWED_HOSTNAMES,
    allowedOriginHostnames: ALLOWED_HOSTNAMES,
    onerror: () => logRefusal("mcp-error", null, deps.log),
  });
  return handler.fetch(request);
}
