// A short Track_Label for the Program's narrow label column (first-visit R4). Pure.
export const MAX_SHORT_NAME = 12;

/**
 * At most 12 characters, never empty, never an ellipsis, deterministic, and unchanged when it already fits.
 * A trailing short token (a bank letter such as "A") is kept so two banks stay apart: "Voice p. A".
 */
export function shortName(label: string): string {
  if (label.length <= MAX_SHORT_NAME) return label.length > 0 ? label : "Track";
  const words = label.trim().split(/\s+/).filter((w) => w.length > 0);
  const first = words[0] ?? "Track";
  const lastWord = words.length > 1 ? (words[words.length - 1] as string) : "";
  const suffix = lastWord.length > 0 && lastWord.length <= 3 ? lastWord : "";
  const tail = suffix === "" ? "" : ` ${suffix}`;
  const middle = words.length > (suffix === "" ? 1 : 2) ? (words[1] as string) : "";
  const initial = middle === "" ? "" : ` ${(Array.from(middle)[0] as string)}.`;
  let head = first;
  const withInitial = `${head}${initial}${tail}`;
  if (initial !== "" && withInitial.length <= MAX_SHORT_NAME) return withInitial;
  if (`${head}${tail}`.length <= MAX_SHORT_NAME) return `${head}${tail}`;
  head = head.slice(0, Math.max(1, MAX_SHORT_NAME - tail.length));
  return `${head}${tail}`.slice(0, MAX_SHORT_NAME);
}