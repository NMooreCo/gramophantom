// A pure, stored-only ZIP writer (the-program R22). No compression, a CRC-32 for each entry, UTF-8
// names, a constant 1980-01-01 time stamp (no clock), no ZIP64 and no dependency.
export interface ZipEntry {
  name: string;
  bytes: Uint8Array;
}
export type ZipRefusal = "empty-name" | "name-too-long" | "bad-name" | "duplicate-name" | "too-many-entries" | "too-large";
export type ZipResult = { ok: true; bytes: Uint8Array } | { ok: false; reason: ZipRefusal; name?: string };

export const MAX_ZIP_ENTRIES = 65535;
export const MAX_ZIP_BYTES = 0xffffffff;
const DOS_TIME = 0x0000;
const DOS_DATE = 0x0021; // 1980-01-01

const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = (CRC_TABLE[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** UTF-8 bytes of a string, by hand (no TextEncoder). */
export function utf8(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return Uint8Array.from(out);
}

export function writeZip(entries: readonly ZipEntry[]): ZipResult {
  if (entries.length > MAX_ZIP_ENTRIES) return { ok: false, reason: "too-many-entries" };
  const seen = new Set<string>();
  const names: Uint8Array[] = [];
  for (const e of entries) {
    if (e.name.length === 0) return { ok: false, reason: "empty-name", name: e.name };
    const n = utf8(e.name);
    if (n.length > 255) return { ok: false, reason: "name-too-long", name: e.name };
    if (/[\\/]/.test(e.name) || e.name.split(/[\\/]/).includes("..") || e.name === "." || e.name === "..") return { ok: false, reason: "bad-name", name: e.name };
    if (seen.has(e.name)) return { ok: false, reason: "duplicate-name", name: e.name };
    seen.add(e.name);
    names.push(n);
  }
  let total = 22;
  entries.forEach((e, i) => {
    total += 30 + (names[i] as Uint8Array).length + e.bytes.length + 46 + (names[i] as Uint8Array).length;
  });
  if (total > MAX_ZIP_BYTES) return { ok: false, reason: "too-large" };
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  let p = 0;
  const offsets: number[] = [];
  const crcs: number[] = [];
  const u16 = (v: number) => {
    dv.setUint16(p, v, true);
    p += 2;
  };
  const u32 = (v: number) => {
    dv.setUint32(p, v >>> 0, true);
    p += 4;
  };
  entries.forEach((e, i) => {
    const name = names[i] as Uint8Array;
    const crc = crc32(e.bytes);
    crcs.push(crc);
    offsets.push(p);
    u32(0x04034b50);
    u16(20);
    u16(0x0800);
    u16(0);
    u16(DOS_TIME);
    u16(DOS_DATE);
    u32(crc);
    u32(e.bytes.length);
    u32(e.bytes.length);
    u16(name.length);
    u16(0);
    out.set(name, p);
    p += name.length;
    out.set(e.bytes, p);
    p += e.bytes.length;
  });
  const dirStart = p;
  entries.forEach((e, i) => {
    const name = names[i] as Uint8Array;
    u32(0x02014b50);
    u16(20);
    u16(20);
    u16(0x0800);
    u16(0);
    u16(DOS_TIME);
    u16(DOS_DATE);
    u32(crcs[i] as number);
    u32(e.bytes.length);
    u32(e.bytes.length);
    u16(name.length);
    u16(0);
    u16(0);
    u16(0);
    u16(0);
    u32(0);
    u32(offsets[i] as number);
    out.set(name, p);
    p += name.length;
  });
  const dirSize = p - dirStart;
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(entries.length);
  u16(entries.length);
  u32(dirSize);
  u32(dirStart);
  u16(0);
  return { ok: true, bytes: out };
}
