// Strict bio parser. Pure.
//
// A bio file starts with a `---` line, a front-matter block, a closing `---` line, then the text:
//
//   ---
//   approved: true
//   sources:
//     - https://example.org/page
//   ---
//   Two or three sentences.
//
// A bio is returned only when `approved` is exactly `true` and at least one source URL exists.
// Anything else (no front matter, a parse failure, another `approved` value, no sources, no text)
// gives no bio.

export interface Bio {
  text: string;
  sources: string[];
}

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function parseBio(source: string): Bio | null {
  try {
    if (typeof source !== "string") return null;
    const lines = source.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
    if (lines[0]?.trimEnd() !== "---") return null;
    let end = -1;
    for (let i = 1; i < lines.length; i++) {
      if (lines[i]?.trimEnd() === "---") {
        end = i;
        break;
      }
    }
    if (end === -1) return null;

    let approved: boolean | null = null;
    let sawApproved = false;
    let inSources = false;
    let sawSources = false;
    const sources: string[] = [];

    for (const raw of lines.slice(1, end)) {
      const line = raw.trimEnd();
      if (line.trim() === "") continue;
      const item = /^\s+-\s+(\S+)$/.exec(line);
      if (item !== null) {
        if (!inSources) return null;
        const url = item[1]!;
        if (!isHttpUrl(url)) return null;
        sources.push(url);
        continue;
      }
      const key = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line);
      if (key === null) return null;
      inSources = false;
      const name = key[1]!;
      const value = key[2]!.trim();
      if (name === "approved") {
        if (sawApproved) return null;
        sawApproved = true;
        if (value === "true") approved = true;
        else return null;
      } else if (name === "sources") {
        if (sawSources || value !== "") return null;
        sawSources = true;
        inSources = true;
      }
    }

    if (approved !== true || sources.length === 0) return null;
    const text = lines
      .slice(end + 1)
      .join("\n")
      .trim();
    if (text === "") return null;
    return { text, sources };
  } catch {
    return null;
  }
}
