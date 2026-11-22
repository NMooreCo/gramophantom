/// <reference types="node" />
import { posix } from "node:path";

/**
 * Purity check for the pure shop modules (src/app/audio/*.ts,
 * src/app/lib/exportSheet.ts, src/app/lib/fileName.ts).
 *
 * Import allow-list (everything else is a forbidden import):
 *  - `import type` / `export type` from src/app/api/ (types only);
 *  - relative imports that resolve to another pure shop module:
 *    any file under src/app/audio/, and src/app/lib/seance.
 * Bare package imports, `node:` imports and anything resolving into
 * src/rights, src/catalog or src/worker are never allowed.
 */

const FORBIDDEN_APIS: readonly string[] = [
  "Date.now",
  "performance",
  "setTimeout",
  "setInterval",
  "requestAnimationFrame",
  "queueMicrotask",
  "Math.random",
  "crypto",
  "document",
  "window",
  "navigator",
  "localStorage",
  "sessionStorage",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "AudioContext",
  "OfflineAudioContext",
  "BaseAudioContext",
  "AudioWorkletNode",
  "AudioBuffer",
  "fs",
];

const ALLOWED_DIRS = ["src/app/audio/"];
const ALLOWED_FILES = ["src/app/lib/seance"];

interface Stripped {
  /** Comments removed, string contents kept (for import specifiers). */
  withStrings: string;
  /** Comments removed and string/template text blanked (for API scan). */
  code: string;
}

function strip(src: string): Stripped {
  let withStrings = "";
  let code = "";
  let i = 0;
  // Stack of open template literals: brace depth inside each `${ }`.
  const templates: number[] = [];
  const emit = (a: string, b: string) => {
    withStrings += a;
    code += b;
  };
  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    const inTemplateText = templates.length > 0 && templates[templates.length - 1] === -1;
    if (inTemplateText) {
      if (c === "\\") {
        emit(c + (n ?? ""), "  ");
        i += 2;
      } else if (c === "`") {
        templates.pop();
        emit(c, c);
        i++;
      } else if (c === "$" && n === "{") {
        templates[templates.length - 1] = 0;
        emit("${", "${");
        i += 2;
      } else {
        emit(c, c === "\n" ? "\n" : " ");
        i++;
      }
      continue;
    }
    if (c === "/" && n === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && n === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end === -1 ? src.length : end + 2;
      const nl = src.slice(i, stop).replace(/[^\n]/g, "");
      emit(nl, nl);
      i = stop;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      const lit = src.slice(i, j + 1);
      emit(lit, c + c);
      i = j + 1;
      continue;
    }
    if (c === "`") {
      templates.push(-1);
      emit(c, c);
      i++;
      continue;
    }
    if (templates.length > 0) {
      const top = templates.length - 1;
      if (c === "{") templates[top] = templates[top]! + 1;
      else if (c === "}") {
        if (templates[top] === 0) {
          templates[top] = -1;
        } else templates[top] = templates[top]! - 1;
      }
    }
    emit(c, c);
    i++;
  }
  return { withStrings, code };
}

function isAllowedImport(fileName: string, spec: string, typeOnly: boolean): boolean {
  if (!spec.startsWith(".")) return false;
  const resolved = posix.normalize(posix.join(posix.dirname(fileName), spec));
  if (resolved.startsWith("src/app/api/") || resolved === "src/app/api") return typeOnly;
  const bare = resolved.replace(/\.(js|ts)$/, "");
  return (
    ALLOWED_DIRS.some((d) => resolved.startsWith(d)) ||
    ALLOWED_FILES.includes(bare)
  );
}

/** Returns one message per violation, e.g. `src/app/audio/chop.ts: forbidden API "Math.random"`. */
export function findViolations(fileName: string, source: string): string[] {
  const out: string[] = [];
  const { withStrings, code } = strip(source);

  const importRe =
    /\b(?:import|export)\s+(type\s+)?[^;'"`]*?\bfrom\s*(["'])([^"'\n]+)\2|\bimport\s*\(?\s*(["'])([^"'\n]+)\4/g;
  for (const m of withStrings.matchAll(importRe)) {
    const spec = m[3] ?? m[5]!;
    const typeOnly = m[1] !== undefined;
    if (!isAllowedImport(fileName, spec, typeOnly)) {
      out.push(`${fileName}: forbidden import "${spec}"`);
    }
  }

  const seen = new Set<string>();
  const report = (api: string) => {
    if (seen.has(api)) return;
    seen.add(api);
    out.push(`${fileName}: forbidden API "${api}"`);
  };
  for (const api of FORBIDDEN_APIS) {
    const re = new RegExp(`(?<![\\w$])${api.replace(".", "\\s*\\.\\s*")}(?![\\w$])`);
    if (re.test(code)) report(api);
  }
  if (/(?<![\w$])new\s+Date\s*\(\s*\)/.test(code)) report("new Date()");
  return out;
}
