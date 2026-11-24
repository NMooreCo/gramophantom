// Small pure helpers for lettering sleeves and writing dates.

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

/** "2027-01-01" becomes "January 1, 2027". Returns the input unchanged if it is not YYYY-MM-DD. */
export function longDate(isoDate: string): string {
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(isoDate);
  if (m === null) return isoDate;
  const month = MONTHS[Number(m[2]) - 1];
  if (month === undefined) return isoDate;
  return `${month} ${Number(m[3])}, ${m[1]}`;
}

/**
 * One personnel entry as a short credit. "Horace Holmes (instrumentalist : cornet)" becomes "Horace Holmes, cornet";
 * "Ethel Waters (vocalist)" becomes "Ethel Waters, vocals"; a group or any other role is the name alone. Names are
 * never changed.
 */
export function playerCredit(entry: string): string {
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(entry.trim());
  if (m === null) return entry.trim();
  const name = (m[1] ?? "").trim();
  const role = (m[2] ?? "").trim();
  const instrument = /^instrumentalist\s*:\s*(.+)$/i.exec(role)?.[1]?.trim();
  if (instrument !== undefined && instrument !== "") return `${name}, ${instrument}`;
  if (/^vocalist$/i.test(role)) return `${name}, vocals`;
  return name;
}

/**
 * The disc's label and catalogue number as one plain line, each said once: "Columbia 14093-D". A catalogue number
 * that already starts with the label is not prefixed again; either part may be missing. Empty string when both are.
 */
export function discLine(label: string | null | undefined, catalogNumber: string | null | undefined): string {
  const company = typeof label === "string" ? label.trim() : "";
  const number = typeof catalogNumber === "string" ? catalogNumber.trim() : "";
  if (number === "") return company;
  if (company === "" || number.toLowerCase().startsWith(company.toLowerCase())) return number;
  return `${company} ${number}`;
}

/**
 * The catalogue number alone: "Columbia 14093-D" with the label "Columbia" becomes "14093-D". A drawn label shows
 * only the number, never a label company's name (respect.md). Null when nothing is left.
 */
export function catalogNumberOnly(catalogNumber: string | null | undefined, label: string | null | undefined): string | null {
  if (typeof catalogNumber !== "string") return null;
  let number = catalogNumber.trim();
  const company = typeof label === "string" ? label.trim() : "";
  if (company !== "" && number.toLowerCase().startsWith(company.toLowerCase())) number = number.slice(company.length).trim();
  return number === "" ? null : number;
}

/** The URL when it is a plain http or https link, otherwise null. Used before any API-supplied link becomes an href. */
export function webUrl(text: string | null | undefined): string | null {
  if (text === null || text === undefined) return null;
  try {
    const u = new URL(text);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

/** The year whose January 1 is the next arrival date, from a clock reading (UTC). */
export function nextArrivalYear(now: Date): number {
  return now.getUTCFullYear() + 1;
}

/**
 * Greedy word wrap for lettering on a sleeve. Every line is at most `maxChars` characters and
 * there are at most `maxLines` lines; text that does not fit ends in an ellipsis. Words longer
 * than a line are broken.
 */
export function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const width = Math.max(2, Math.floor(maxChars));
  const limit = Math.max(1, Math.floor(maxLines));
  const words = text.split(/\s+/).filter((w) => w !== "");
  const lines: string[] = [];
  let current = "";
  let truncated = false;

  const push = (line: string): boolean => {
    if (lines.length >= limit) {
      truncated = true;
      return false;
    }
    lines.push(line);
    return true;
  };

  outer: for (const original of words) {
    let word = original;
    while (Array.from(word).length > width) {
      if (current !== "") {
        if (!push(current)) break outer;
        current = "";
      }
      const chars = Array.from(word);
      if (!push(chars.slice(0, width).join(""))) break outer;
      word = chars.slice(width).join("");
    }
    if (word === "") continue;
    const joined = current === "" ? word : `${current} ${word}`;
    if (Array.from(joined).length <= width) {
      current = joined;
    } else {
      if (!push(current)) break;
      current = word;
    }
  }
  if (current !== "" && !truncated) push(current);

  if (truncated && lines.length > 0) {
    const last = Array.from(lines[lines.length - 1] ?? "");
    const room = width - 1;
    lines[lines.length - 1] = `${last.slice(0, room).join("").trimEnd()}…`;
  }
  return lines;
}
