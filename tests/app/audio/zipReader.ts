// A test-only, pure reader for the stored-only archives of src/app/audio/zip.ts (the-program R22.7).
// It never ships: it lives under tests/.
export interface ReadEntry {
  name: string;
  bytes: Uint8Array;
  crc: number;
  compressed: number;
  size: number;
}

function decodeUtf8(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; ) {
    const c = b[i] as number;
    let cp: number;
    if (c < 0x80) {
      cp = c;
      i += 1;
    } else if (c < 0xe0) {
      cp = ((c & 31) << 6) | ((b[i + 1] as number) & 63);
      i += 2;
    } else if (c < 0xf0) {
      cp = ((c & 15) << 12) | (((b[i + 1] as number) & 63) << 6) | ((b[i + 2] as number) & 63);
      i += 3;
    } else {
      cp = ((c & 7) << 18) | (((b[i + 1] as number) & 63) << 12) | (((b[i + 2] as number) & 63) << 6) | ((b[i + 3] as number) & 63);
      i += 4;
    }
    s += String.fromCodePoint(cp);
  }
  return s;
}

export function readZip(zip: Uint8Array): { count: number; entries: ReadEntry[] } {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  if (dv.getUint32(end, true) !== 0x06054b50) throw new Error("no end record");
  const count = dv.getUint16(end + 10, true);
  let p = dv.getUint32(end + 16, true);
  const entries: ReadEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("bad central entry");
    const crc = dv.getUint32(p + 16, true);
    const compressed = dv.getUint32(p + 20, true);
    const size = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const local = dv.getUint32(p + 42, true);
    const name = decodeUtf8(zip.subarray(p + 46, p + 46 + nameLen));
    if (dv.getUint32(local, true) !== 0x04034b50) throw new Error("bad local header");
    if (dv.getUint16(local + 8, true) !== 0) throw new Error("not stored");
    const lNameLen = dv.getUint16(local + 26, true);
    const extra = dv.getUint16(local + 28, true);
    const at = local + 30 + lNameLen + extra;
    entries.push({ name, bytes: zip.slice(at, at + compressed), crc, compressed, size });
    p += 46 + nameLen;
  }
  return { count, entries };
}
