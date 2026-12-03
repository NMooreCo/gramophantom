// Shared songs: the pure rules the App and the Worker both use (song-sharing R3, R4).
// Pure: no I/O, no clock, no DOM, no Web Audio. The Song_Id hash is computed here by hand (SHA-256),
// because the purity check for src/app/audio forbids the Web Crypto API and the Worker and App must agree.
//
// Identifier_Shapes are the shapes the App generates, which are narrower than what parseProjectText accepts:
//   patch id   a FACTORY_PRESETS id, or `user-<n>` (nextUserId's output: n a positive integer, no leading zeros)
//   Lane_Kind  `original`, `voice`, `band`, or `instrument-<name>` (name 1..40 of a-z 0-9 in hyphen-joined groups,
//              the catalog's parseStemKind rule, not guestEntry.ts's looser 52)

import { FACTORY_PRESETS } from "./factoryPresets.js";
import type { ProjectFile } from "./projectSchema.js";
import { ENGINE_NAMES } from "./mutatePatch.js";
import { isFormSceneName, SCENE_LETTERS } from "./sceneModel.js";
import { bankLetter, sliceLabel } from "./padBank.js";
import type { Pad } from "./padBank.js";
import type { EngineKind } from "./synthParams/types.js";

export type IdentifierField = "patch-id" | "lane-key" | "phrase-kind" | "slice-lane";

/** A refusal names the field kind only, never the value. */
export interface IdentifierRefusal {
  readonly ok: false;
  readonly field: IdentifierField;
}

export interface CanonicalizeOk {
  readonly ok: true;
  /** Every Free_Text_Field holds its Neutral_Default. */
  readonly project: ProjectFile;
}

export type CanonicalizeResult = CanonicalizeOk | IdentifierRefusal;

/** A Guest_Record's title and artist as the catalog has it. Keyed by Guest_Entry id. */
export type GuestCatalogLookup = (guestId: string) => { title: string; artist: string } | null;

/** The Song_Id alphabet and length. */
export const SONG_ID_PATTERN = /^[A-Za-z0-9_-]{16}$/;

const FACTORY_IDS: ReadonlySet<string> = new Set(FACTORY_PRESETS.map((f) => f.id));
const USER_PATCH_ID = /^user-[1-9][0-9]*$/;
const LANE_KIND = /^(?:original|voice|band|instrument-(?=[a-z0-9-]{1,40}$)[a-z0-9]+(?:-[a-z0-9]+)*)$/;

/** True for a factory preset id or `user-<n>`. */
export function isPatchIdShape(id: unknown): boolean {
  return typeof id === "string" && (FACTORY_IDS.has(id) || USER_PATCH_ID.test(id));
}

/** True for `original`, `voice`, `band` or `instrument-<name>`. */
export function isLaneKindShape(kind: unknown): boolean {
  return typeof kind === "string" && LANE_KIND.test(kind);
}

/**
 * Checks every Identifier_Field of a parsed Project against its Identifier_Shape. Returns the first
 * refusal, naming the kind of field and never its value, or null when every field is in shape. Never throws.
 */
export function checkIdentifiers(project: ProjectFile): IdentifierRefusal | null {
  const refuse = (field: IdentifierField): IdentifierRefusal => ({ ok: false, field });

  for (const p of project.patches) {
    if (!isPatchIdShape(p.id)) return refuse("patch-id");
  }
  for (const scene of project.scenes) {
    if (scene === null) continue;
    for (const key of Object.keys(scene.lanes)) {
      if (!isLaneKindShape(key)) return refuse("lane-key");
    }
    if (scene.phrase !== null && !isLaneKindShape(scene.phrase.kind)) return refuse("phrase-kind");
    for (const part of scene.parts) {
      if (!isPatchIdShape(part.patchId)) return refuse("patch-id");
    }
  }
  for (const bank of project.banks) {
    for (const pad of bank.pads) {
      if (pad !== null && !isLaneKindShape(pad.slice.lane)) return refuse("slice-lane");
    }
  }
  return null;
}

/**
 * Refuses an out-of-shape Identifier_Field (naming the kind only), otherwise returns a copy of the Project
 * with every Free_Text_Field set to its Neutral_Default (song-sharing R4.1, R4.3, R4.7, R4.8, R4.9, R4.11):
 *   Patch name  `<ENGINE_NAMES[engine]> <n>`, n the 1-based place among embedded patches of the same engine
 *   Scene name  the Scene letter for its slot
 *   Bank name   `Bank <letter>` for its position
 *   Pad label   sliceLabel(pad.slice)
 *   Guest       title and artist from `guestCatalog`; as sent when it answers null
 * The result depends only on non-text content, so applying it twice gives the same Project. Never throws.
 */
export function canonicalizeSharedProject(project: ProjectFile, guestCatalog: GuestCatalogLookup): CanonicalizeResult {
  const refusal = checkIdentifiers(project);
  if (refusal !== null) return refusal;

  const seen = new Map<EngineKind, number>();
  const patches = project.patches.map((e) => {
    const n = (seen.get(e.patch.engine) ?? 0) + 1;
    seen.set(e.patch.engine, n);
    return { ...e, patch: { ...e.patch, name: `${ENGINE_NAMES[e.patch.engine]} ${n}` } };
  });
  // song-timing R2.10: a fixed form name stays; any other name (free text) becomes the Scene's letter.
  const scenes = project.scenes.map((s, i) =>
    s === null ? null : { ...s, name: isFormSceneName(s.name) ? s.name : (SCENE_LETTERS[i] ?? s.name) },
  );
  const banks = project.banks.map((b, i) => ({
    ...b,
    name: `Bank ${bankLetter(i)}`,
    pads: b.pads.map((p): Pad => (p === null ? null : { ...p, label: sliceLabel(p.slice) })),
  }));
  const guests = project.guests.map((g) => {
    const found = guestCatalog(g.id);
    return found === null ? g : { ...g, title: found.title, artist: found.artist };
  });
  return { ok: true, project: { ...project, patches, scenes, banks, guests } };
}

// ─── SHA-256 ─────────────────────────────────────────────────────────────────

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
  0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
  0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
  0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
  0xc67178f2,
];

/** UTF-8 bytes of a string. A lone surrogate becomes U+FFFD, as TextEncoder does. */
function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i += 1;
      } else c = 0xfffd;
    } else if (c >= 0xdc00 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

function sha256(bytes: number[]): number[] {
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bitLength = bytes.length * 8;
  const data = bytes.slice();
  data.push(0x80);
  while (data.length % 64 !== 56) data.push(0);
  const hi = Math.floor(bitLength / 0x100000000);
  const lo = bitLength >>> 0;
  data.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
  data.push((lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);

  const w = new Array<number>(64).fill(0);
  for (let off = 0; off < data.length; off += 64) {
    for (let t = 0; t < 16; t++) {
      const j = off + t * 4;
      w[t] = ((data[j]! << 24) | (data[j + 1]! << 16) | (data[j + 2]! << 8) | data[j + 3]!) | 0;
    }
    for (let t = 16; t < 64; t++) {
      const a = w[t - 15]!;
      const b = w[t - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[t] = (w[t - 16]! + s0 + w[t - 7]! + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h as [number, number, number, number, number, number, number, number];
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[t]! + w[t]!) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] = (h[0]! + a) | 0;
    h[1] = (h[1]! + b) | 0;
    h[2] = (h[2]! + c) | 0;
    h[3] = (h[3]! + d) | 0;
    h[4] = (h[4]! + e) | 0;
    h[5] = (h[5]! + f) | 0;
    h[6] = (h[6]! + g) | 0;
    h[7] = (h[7]! + hh) | 0;
  }
  const out: number[] = [];
  for (const word of h) out.push((word >>> 24) & 255, (word >>> 16) & 255, (word >>> 8) & 255, word & 255);
  return out;
}

const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** The Song_Id: the first 16 base64url characters of the SHA-256 of the UTF-8 Canonical_Text. */
export async function songId(canonicalText: string): Promise<string> {
  const digest = sha256(utf8Bytes(canonicalText));
  // 12 bytes give exactly 16 base64url characters with no padding.
  let id = "";
  for (let i = 0; i < 12; i += 3) {
    const n = (digest[i]! << 16) | (digest[i + 1]! << 8) | digest[i + 2]!;
    id += B64URL[(n >> 18) & 63]! + B64URL[(n >> 12) & 63]! + B64URL[(n >> 6) & 63]! + B64URL[n & 63]!;
  }
  return id;
}
