// Pure Range header parsing for the audio route. Single `bytes=` ranges only.
// A header that is not valid `bytes=` syntax, or that names more than one range, is ignored
// and the full body is sent (RFC 9110 allows a server to ignore a Range header).

export type RangeResult =
  | { kind: "full" }
  | { kind: "range"; start: number; end: number }
  | { kind: "unsatisfiable" };

const FULL: RangeResult = { kind: "full" };
const UNSATISFIABLE: RangeResult = { kind: "unsatisfiable" };

const SPEC = /^(\d*)-(\d*)$/;

export function parseRange(header: string | null | undefined, size: number): RangeResult {
  if (typeof header !== "string" || !Number.isSafeInteger(size) || size < 0) return FULL;
  const text = header.trim();
  if (!text.startsWith("bytes=")) return FULL;
  const spec = text.slice("bytes=".length).trim();
  if (spec.includes(",")) return FULL;
  const match = SPEC.exec(spec);
  if (match === null) return FULL;
  const first = match[1] ?? "";
  const last = match[2] ?? "";

  if (first === "" && last === "") return FULL;

  if (first === "") {
    // Suffix range: the last n bytes.
    const n = Number(last);
    if (n === 0 || size === 0) return UNSATISFIABLE;
    return { kind: "range", start: Math.max(0, size - n), end: size - 1 };
  }

  const start = Number(first);
  if (last !== "" && Number(last) < start) return FULL; // not a valid byte-range-spec
  if (start >= size) return UNSATISFIABLE;
  const end = last === "" ? size - 1 : Math.min(Number(last), size - 1);
  return { kind: "range", start, end };
}
