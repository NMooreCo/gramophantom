// Pure: the short text that names a Shelf_Song in a bounced file's name.
// It goes into the `kind` slot of exportFileName, which still does all cleaning and capping.

/** The cap exportFileName puts on `kind`. */
export const KIND_MAX = 48;

const TAKE_SUFFIX = /-take-\d+$/;

function reduce(name: string): string {
  const out = String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return out === "" ? "song" : out;
}

function cutTrim(s: string, max: number): string {
  return s.slice(0, Math.max(0, max)).replace(/-+$/g, "");
}

/** Lower-case letters, digits and single hyphens, then `-take-<n>` for a Take. The name part is cut to fit `max`, never the take part. */
export function songTag(name: string, take: number | null, max: number): string {
  const hasTake = take !== null && Number.isInteger(take) && take >= 1;
  let suffix = hasTake ? `-take-${take}` : "";
  let base = reduce(name);
  const own = hasTake ? `take-${take}` : "";
  if (hasTake && (base === own || base.endsWith(`-${own}`))) {
    // The name already says this take: strip it so the suffix states it once.
    base = base === own ? "" : base.slice(0, base.length - own.length - 1);
    if (base === "") return own;
  } else if (!hasTake && TAKE_SUFFIX.test(`-${base}`)) {
    // A takeless song whose name ends in take-<n> must not look like that take.
    suffix = "-song";
  }
  const room = Math.max(1, max - suffix.length);
  const cut = cutTrim(base, room);
  return (cut === "" ? base.slice(0, 1) : cut) + suffix;
}

/** `${base}-${tag}`, at most 48 characters. The base kind (and any track name in it) survives; the tag is cut, keeping its take part. */
export function bounceKind(base: string, tag: string): string {
  const avail = KIND_MAX - base.length - 1;
  if (avail < 1) return base.slice(0, KIND_MAX);
  if (tag.length <= avail) return `${base}-${tag}`;
  const m = TAKE_SUFFIX.exec(tag);
  const suffix = m === null ? "" : m[0];
  const room = avail - suffix.length;
  let cut: string;
  if (room >= 1) {
    cut = cutTrim(tag.slice(0, tag.length - suffix.length), room) + suffix;
    if (cut.startsWith("-")) cut = cut.replace(/^-+/, "");
  } else {
    cut = (suffix === "" ? tag : suffix).slice(-avail).replace(/^-+/, "");
  }
  return cut === "" ? base : `${base}-${cut}`;
}
