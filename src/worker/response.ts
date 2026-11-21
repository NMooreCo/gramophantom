// Response helpers. The Refusal is built here, from constants only, so no reason, id or record
// content can reach its status, headers or body.

import { ID_PATTERN } from "../catalog/types.js";

const REFUSAL_BODY = '{"error":"not-found"}';

const REFUSAL_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "content-length": String(new TextEncoder().encode(REFUSAL_BODY).length),
} as const;

/**
 * The one response for every refused request. Nothing but the method is passed in.
 * HEAD sends the same status and headers as GET, with no body.
 */
export function refusal(method: "GET" | "HEAD" = "GET"): Response {
  return new Response(method === "HEAD" ? null : REFUSAL_BODY, { status: 404, headers: REFUSAL_HEADERS });
}

/** 405 for a method the route does not accept. It depends on the method only, never on a record. */
export function methodNotAllowed(allow = "GET"): Response {
  return new Response(null, {
    status: 405,
    headers: {
      allow,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

/** A JSON response. The body is always stringified here, so a handler cannot send raw text. */
export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}

/** A 400 for a bad request parameter. The body names no record. */
export function badRequest(message: string): Response {
  return json({ error: "bad-request", message }, 400);
}

/**
 * Logs why a request was refused, as a category and, when it has the id shape, the id.
 * Nothing from the request or from a record (title, performers, notes) is logged.
 */
export function logRefusal(reason: string, id?: string | null, log: (line: string) => void = console.log): void {
  const safeId = typeof id === "string" && ID_PATTERN.test(id) ? id : null;
  log(JSON.stringify({ event: "refusal", reason, id: safeId }));
}
