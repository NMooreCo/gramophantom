// Pure: builds the one safe file name an export download may use.
// Catalog text reaches `download` only through exportFileName.

export interface FileNameParts {
  artist: string;
  title: string;
  year: string;
  kind: string;
}

const MAX_UNITS = 120;
const MAX_BYTES = 240;
const YEAR_CAP = 16;
const KIND_CAP = 48;
const SEP = " - ";

const UNSAFE =
  /[<>:"/\\|?*\u0000-\u001F\u007F-\u009F\u2028\u2029\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

const DEVICE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/;

function strip(s: string): string {
  return s.replace(/^[ .]+|[ .]+$/g, "");
}

function clean(value: unknown, fallback: string): string {
  const text = String(value ?? "")
    .normalize("NFC")
    .replace(UNSAFE, " ")
    .replace(/\s+/g, " ");
  return strip(text) || fallback;
}

function capUnits(s: string, max: number): string {
  let out = "";
  for (const ch of s) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return strip(out) || s.slice(0, 1);
}

function utf8Bytes(s: string): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0) as number;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

function cpLength(s: string): number {
  let n = 0;
  for (const _ of s) n += 1;
  return n;
}

function dropLast(s: string): string {
  const cps = Array.from(s);
  cps.pop();
  return strip(cps.join(""));
}

function compose(p: FileNameParts, ext: string): string {
  return p.artist + SEP + p.title + SEP + p.year + SEP + p.kind + ext;
}

function fits(name: string): boolean {
  return name.length <= MAX_UNITS && utf8Bytes(name) <= MAX_BYTES;
}

function shrink(p: FileNameParts, ext: string): FileNameParts {
  const q = { ...p };
  while (!fits(compose(q, ext))) {
    const a = cpLength(q.artist);
    const t = cpLength(q.title);
    if (a > 1 || t > 1) {
      if (a > t) q.artist = dropLast(q.artist) || q.artist.slice(0, 1);
      else q.title = dropLast(q.title) || q.title.slice(0, 1);
    } else if (cpLength(q.kind) > 1) {
      q.kind = dropLast(q.kind) || q.kind.slice(0, 1);
    } else if (cpLength(q.year) > 1) {
      q.year = dropLast(q.year) || q.year.slice(0, 1);
    } else {
      break;
    }
  }
  return q;
}

export function exportFileName(parts: FileNameParts, ext: ".wav" | ".txt"): string {
  let p: FileNameParts = {
    artist: clean(parts?.artist, "Unknown artist"),
    title: clean(parts?.title, "Untitled"),
    year: capUnits(clean(parts?.year, "undated"), YEAR_CAP),
    kind: capUnits(clean(parts?.kind, "stem"), KIND_CAP),
  };
  p = shrink(p, ext);
  let name = compose(p, ext);

  const first = (name.split(".")[0] ?? "").replace(/ +$/, "").toUpperCase();
  if (DEVICE.test(first)) {
    p = shrink({ ...p, artist: "_" + p.artist }, ext);
    name = compose(p, ext);
  }
  return name;
}
