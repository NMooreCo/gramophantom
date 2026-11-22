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

export const MANIFEST_OPTIONAL_KEYS = ["tempoMap", "musicalKey", "loopPoints", "durationSec"] as const;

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
  tempoMap?: { medianBpm: number; beats: number[] };
  musicalKey?: string;
  loopPoints?: { startSec: number; endSec: number }[];
  durationSec?: number;
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

const has = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);

function hasExactKeys(o: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(o);
  return own.length === keys.length && keys.every((k) => has(o, k));
}

function isFiniteNumber(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x);
}

function validTempoMap(x: unknown): x is { medianBpm: number; beats: number[] } {
  if (!isPlainObject(x) || !hasExactKeys(x, ["medianBpm", "beats"])) return false;
  const { medianBpm, beats } = x;
  if (!isFiniteNumber(medianBpm) || medianBpm <= 0 || medianBpm > 400) return false;
  if (!Array.isArray(beats) || beats.length < 2 || beats.length > 20000) return false;
  let prev = -Infinity;
  for (const b of beats) {
    if (!isFiniteNumber(b) || b < 0 || b <= prev) return false;
    prev = b;
  }
  return true;
}

function validMusicalKey(x: unknown): x is string {
  return typeof x === "string" && x.length >= 1 && x.length <= 64 && x.trim().length > 0;
}

function validLoopPoints(x: unknown): x is { startSec: number; endSec: number }[] {
  if (!Array.isArray(x) || x.length < 1 || x.length > 16) return false;
  return x.every(
    (p) =>
      isPlainObject(p) &&
      hasExactKeys(p, ["startSec", "endSec"]) &&
      isFiniteNumber(p.startSec) &&
      isFiniteNumber(p.endSec) &&
      p.startSec >= 0 &&
      p.startSec < p.endSec,
  );
}

function validDuration(x: unknown): x is number {
  return isFiniteNumber(x) && x > 0 && x <= 3600;
}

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
 * Strict check of one manifest file: the 13 required keys plus any of the four optional
 * keys (`MANIFEST_OPTIONAL_KEYS`), each with a valid value. Any other key is refused.
 * `model` and `version` may be `null` or a string here; the Policy decides whether a
 * published file may do without them.
 */
export function parseManifestFile(file: unknown): Decision<ManifestFile> {
  const bad = (reason: "bad-file-field" | "bad-kind" | "bad-format"): Decision<ManifestFile> => ({
    allow: false,
    reason,
  });
  if (!isPlainObject(file)) return bad("bad-file-field");

  for (const key of MANIFEST_FILE_KEYS) {
    if (!has(file, key)) return bad("bad-file-field");
  }
  const allowed: readonly string[] = [...MANIFEST_FILE_KEYS, ...MANIFEST_OPTIONAL_KEYS];
  for (const key of Object.keys(file)) {
    if (!allowed.includes(key)) return bad("bad-file-field");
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

  if (has(file, "tempoMap") && !validTempoMap(file.tempoMap)) return bad("bad-file-field");
  if (has(file, "musicalKey") && !validMusicalKey(file.musicalKey)) return bad("bad-file-field");
  if (has(file, "loopPoints") && !validLoopPoints(file.loopPoints)) return bad("bad-file-field");
  if (has(file, "durationSec") && !validDuration(file.durationSec)) return bad("bad-file-field");

  const optional: Partial<Pick<ManifestFile, "tempoMap" | "musicalKey" | "loopPoints" | "durationSec">> = {};
  if (has(file, "tempoMap")) optional.tempoMap = file.tempoMap as ManifestFile["tempoMap"];
  if (has(file, "musicalKey")) optional.musicalKey = file.musicalKey as string;
  if (has(file, "loopPoints")) optional.loopPoints = file.loopPoints as ManifestFile["loopPoints"];
  if (has(file, "durationSec")) optional.durationSec = file.durationSec as number;

  return {
    allow: true,
    value: {
      ...optional,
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
