// PreToolUse guard for src/rights/ and tests/rights/.
// Reads the hook event JSON on stdin. Exit 2 blocks the tool call and sends
// stderr back to the agent. Exit 0 allows it.
//
// Approval: the user creates the file .kiro/approve-rights-edit from their own
// terminal. The guard allows exactly one protected call, then deletes the file.

import { existsSync, readFileSync, unlinkSync } from "node:fs";
import path from "node:path";

const TOKEN = ".kiro/approve-rights-edit";

// Input keys that hold file paths. Other keys (file text, replacement text) are ignored.
const PATH_KEYS = new Set([
  "path",
  "paths",
  "file",
  "file_path",
  "filePath",
  "targetFile",
  "sourcePath",
  "destinationPath",
]);

const SHELL_TOOLS = new Set(["execute_pwsh", "execute_bash", "shell", "execute_cmd"]);

const WRITE_VERBS =
  /(set-content|add-content|out-file|clear-content|remove-item|move-item|copy-item|rename-item|new-item|\bdel\b|\berase\b|\brm\b|\bmv\b|\bcp\b|\bmkdir\b|\btee\b|sed\s+-i|\bgit\s+(checkout|restore|reset|stash|apply|am|rm|mv|clean|revert)\b|writeall|>>?)/i;

function fail(message) {
  process.stderr.write(message + "\n");
  process.exit(2);
}

let event;
try {
  event = JSON.parse(readFileSync(0, "utf8"));
} catch {
  fail("rights-guard: could not read the hook event, so the call is blocked (fail closed).");
}

const cwd = event.cwd || process.cwd();
const toolName = event.tool_name || "";
const input = event.tool_input || {};

// Normalise to a workspace-relative, forward-slash, lowercase path.
function rel(p) {
  const abs = path.resolve(cwd, p);
  return path.relative(cwd, abs).split(path.sep).join("/").toLowerCase();
}

function collectPaths(value, key, out) {
  if (typeof value === "string") {
    if (PATH_KEYS.has(key)) out.push(value);
  } else if (Array.isArray(value)) {
    for (const v of value) collectPaths(v, key, out);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) collectPaths(v, k, out);
  }
}

const PROTECTED_DIR = /^(src|tests)\/rights(\/|$)/;
const PROTECTED_SELF = /^(\.kiro\/approve-rights-edit$|\.kiro\/hooks\/rights-|\.github\/workflows\/rights-tests\.yml$)/;

let hits = [];
if (SHELL_TOOLS.has(toolName)) {
  const command = String(input.command ?? "");
  const mentionsPath = /(src|tests)[\\/]+rights/i.test(command);
  const mentionsSelf = /approve-rights-edit|\.kiro[\\/]+hooks[\\/]+rights-|rights-tests\.yml/i.test(command);
  if ((mentionsPath || mentionsSelf) && WRITE_VERBS.test(command)) hits.push(command);
} else {
  const paths = [];
  collectPaths(input, "", paths);
  hits = paths.filter((p) => {
    const r = rel(p);
    return PROTECTED_DIR.test(r) || PROTECTED_SELF.test(r);
  });
}

if (hits.length === 0) process.exit(0);

const tokenPath = path.resolve(cwd, TOKEN);
if (existsSync(tokenPath)) {
  try {
    unlinkSync(tokenPath); // one approval covers one tool call
  } catch {
    fail("rights-guard: could not consume the approval file, so the call is blocked.");
  }
  process.exit(0);
}

fail(
  [
    `BLOCKED by rights-guard: ${toolName} targets a protected path (${hits[0]}).`,
    "src/rights/ and tests/rights/ hold the rights gate and its property tests. Edits there need the user's approval for each call, so that no one can weaken a test to make the code pass.",
    "Do not retry, and do not work around this with another tool, a shell command or a copy of the file.",
    "Tell the user exactly what you want to change and why, then ask them to approve it by running this in their own terminal:",
    "    New-Item .kiro/approve-rights-edit -ItemType File",
    "The approval covers one tool call and is then deleted.",
  ].join("\n"),
);
