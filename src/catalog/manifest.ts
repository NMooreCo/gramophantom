// The gramophantom-manifest/1 shape and strict field validation. Pure.

import {
  ID_PATTERN,
  parseStemFormat,
  parseStemKind,
  STEM_STATUSES,
} from "./types.js";
import type { Decision, StemFormat, StemKind, StemStatus } from "./types.js";

export const MANIFEST_FORMAT = "gramophantom-manifest/1";

export const MANIFEST_FILE_KEYS = [
  "side",
  "kind",
  "format",
  "path",
  "sha256",
  "bytes",
  "kbps",
  "sourceUrl",
  "model",
  "version",
  "settings",
  "quality",
  "status",
] as const;

export interface ManifestFile {
  side: string;
  kind: StemKind;
  format: StemFormat;
  path: string;
  sha256: string;
  bytes: number;
  kbps: number | null;
  sourceUrl: string;
  model: string | null;
  version: string | null;
  settings: Record<string, unknown>;
  quality: Record<string, unknown> | null;
  status: StemStatus;
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

export function isPlainObject(x: unknown): x is Record<string, unknown> {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
}

/** The manifest `format` must be exactly `gramophantom-manifest/1` and `files` must be an array. */
export function parseManifest(manifest: unknown): Decision<{ files: unknown[] }> {
  if (!isPlainObject(manifest)) return { allow: false, reason: "bad-manifest" };
  if (manifest.format !== MANIFEST_FORMAT) return { allow: false, reason: "bad-manifest" };
  const files = manifest.files;
  if (!Array.isArray(files)) return { allow: false, reason: "bad-manifest" };
  return { allow: true, value: { files } };
}

/**
 * Strict check of one manifest file: exactly the 13 keys, each with a valid value.
 * `model` and `version` may be `null` or a string here; the Policy decides whether a
 * published file may do without them.
 */
export function parseManifestFile(file: unknown): Decision<ManifestFile> {
  const bad = (reason: "bad-file-field" | "bad-kind" | "bad-format"): Decision<ManifestFile> => ({
    allow: false,
    reason,
  });
  if (!isPlainObject(file)) return bad("bad-file-field");

  const keys = Object.keys(file);
  if (keys.length !== MANIFEST_FILE_KEYS.length) return bad("bad-file-field");
  for (const key of MANIFEST_FILE_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(file, key)) return bad("bad-file-field");
  }

  const kind = parseStemKind(file.kind);
  if (kind === null) return bad("bad-kind");
  const format = parseStemFormat(file.format);
  if (format === null) return bad("bad-format");

  const { side, path, sha256, bytes, kbps, sourceUrl, model, version, settings, quality, status } = file;

  if (typeof side !== "string" || !ID_PATTERN.test(side)) return bad("bad-file-field");
  if (typeof path !== "string" || path.length === 0) return bad("bad-file-field");
  if (typeof sha256 !== "string" || !SHA256_PATTERN.test(sha256)) return bad("bad-file-field");
  if (typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 0) return bad("bad-file-field");
  if (kbps !== null && (typeof kbps !== "number" || !Number.isSafeInteger(kbps) || kbps <= 0)) {
    return bad("bad-file-field");
  }
  if (typeof sourceUrl !== "string" || sourceUrl.length === 0) return bad("bad-file-field");
  if (model !== null && typeof model !== "string") return bad("bad-file-field");
  if (version !== null && typeof version !== "string") return bad("bad-file-field");
  if (!isPlainObject(settings)) return bad("bad-file-field");
  if (quality !== null && !isPlainObject(quality)) return bad("bad-file-field");
  if (quality === null && kind !== "original") return bad("bad-file-field");
  if (typeof status !== "string" || !(STEM_STATUSES as readonly string[]).includes(status)) {
    return bad("bad-file-field");
  }

  return {
    allow: true,
    value: {
      side,
      kind,
      format,
      path,
      sha256,
      bytes,
      kbps,
      sourceUrl,
      model,
      version,
      settings,
      quality,
      status: status as StemStatus,
    },
  };
}
