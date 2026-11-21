// /mcp and /mcp/*: no MCP server exists yet, so every request gets the Refusal.
// When one is added, it must answer only through the Policy.

import { refusal } from "../response.js";

export function handleMcp(request: Request): Response {
  return refusal(request.method === "HEAD" ? "HEAD" : "GET");
}
