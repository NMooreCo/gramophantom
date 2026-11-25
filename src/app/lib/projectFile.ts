// Project file export and import (Requirements 12.7, 12.9, 12.10, 12.11, 12.12).
// Pure: no DOM, no storage. The caller downloads the text and applies a confirmed result.

import { mergeImported } from "../audio/patchLibrary.js";
import type { LibraryEntry, MergeResult } from "../audio/patchLibrary.js";
import { parseProjectText, serializeProject } from "../audio/projectSchema.js";
import type { ProjectFile, ProjectRefusal } from "../audio/projectSchema.js";
import { exportFileName } from "./fileName.js";

export const PROJECT_FILE_SUFFIX = ".gramophantom.json";

// exportFileName builds "<artist> - <title> - <year> - <kind><ext>". The project name goes in the
// artist slot (so it gets the same cleaning and length caps) and the fixed rest is cut off again.
const TAIL = " - p - y - k.txt";

export interface ProjectExport {
  fileName: string;
  text: string;
}

/** The download for a Project: its JSON and a safe `<name>.gramophantom.json` file name. */
export function exportProjectFile(project: ProjectFile, name: string): ProjectExport {
  let base = "Untitled song";
  try {
    const full = exportFileName({ artist: name.trim() || base, title: "p", year: "y", kind: "k" }, ".txt");
    if (full.endsWith(TAIL)) base = full.slice(0, full.length - TAIL.length) || base;
  } catch {
    // keep the fallback name
  }
  return { fileName: base + PROJECT_FILE_SUFFIX, text: serializeProject(project) };
}

export type ProjectImportResult =
  | { ok: false; reason: ProjectRefusal; message: string }
  | {
      ok: true;
      /** True when the open Project has content, so the user must confirm before replacing it. */
      needsConfirmation: boolean;
      project: ProjectFile;
      /** The user's Patch_Library after adding the embedded Patches the library lacked. */
      library: LibraryEntry[];
      merge: MergeResult;
    };

/**
 * Check a Project file's text against the open record. Never throws, and changes nothing: the caller
 * replaces the Project (and stores `library`) only after any confirmation. Library Patches that exist
 * are never changed; only missing embedded ones are added.
 */
export function importProjectFile(
  text: string,
  openRecordId: string,
  hasContent: boolean,
  userEntries: readonly LibraryEntry[] = [],
): ProjectImportResult {
  try {
    const parsed = parseProjectText(text, openRecordId);
    if (!parsed.ok) return { ok: false, reason: parsed.reason, message: parsed.message };
    const merge = mergeImported(
      userEntries,
      parsed.project.patches.map((e) => e.patch),
    );
    return {
      ok: true,
      needsConfirmation: hasContent,
      project: parsed.project,
      library: merge.entries,
      merge,
    };
  } catch {
    return { ok: false, reason: "not-json", message: "That file is not readable as a project." };
  }
}
