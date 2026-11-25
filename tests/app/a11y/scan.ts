// A small accessibility scan over the well-formed markup React's renderToStaticMarkup produces.
// No dependency. It resolves aria-label, aria-labelledby (by id), <label for>, wrapped labels,
// alt, title and text content, and reports the rules below.

export type Rule = "nameless-control" | "toggle-state" | "nameless-dialog" | "tab-state" | "checkable-state";

export interface Violation {
  rule: Rule;
  tag: string;
  detail: string;
}

interface Node {
  tag: string;
  attrs: Record<string, string>;
  parent: Node | null;
  children: (Node | string)[];
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const NAMED_ROLES = new Set(["slider", "checkbox", "switch", "button", "tab"]);
// An ARIA checkable role (not a native input) must say whether it is checked.
const CHECKABLE_ROLES = new Set(["checkbox", "switch", "menuitemcheckbox", "menuitemradio", "radio"]);

function decode(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function parseAttrs(src: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s=/>]+)(?:="([^"]*)")?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) attrs[(m[1] as string).toLowerCase()] = decode(m[2] ?? "");
  return attrs;
}

/** Builds a tree from markup. Closing tags pop to the nearest matching open element. */
export function parseMarkup(html: string): Node {
  const root: Node = { tag: "#root", attrs: {}, parent: null, children: [] };
  let cur = root;
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][^\s/>]*)((?:[^>"]|"[^"]*")*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (m[5] !== undefined) {
      cur.children.push(decode(m[5]));
    } else if (m[2] !== undefined) {
      const tag = m[2].toLowerCase();
      if (m[1] === "/") {
        let n: Node | null = cur;
        while (n !== null && n.tag !== tag) n = n.parent;
        if (n?.parent) cur = n.parent;
      } else {
        const node: Node = { tag, attrs: parseAttrs(m[3] ?? ""), parent: cur, children: [] };
        cur.children.push(node);
        if (!VOID.has(tag) && m[4] !== "/") cur = node;
      }
    }
  }
  return root;
}

function walk(n: Node, visit: (n: Node) => void): void {
  for (const c of n.children) {
    if (typeof c === "string") continue;
    visit(c);
    walk(c, visit);
  }
}

function hiddenFromTree(n: Node): boolean {
  for (let p: Node | null = n; p !== null; p = p.parent) {
    if (p.attrs["aria-hidden"] === "true" || "hidden" in p.attrs) return true;
  }
  return false;
}

/** The text an element contributes: text nodes, img alt, and descendants' aria-label. Hidden subtrees add nothing. */
function textOf(n: Node): string {
  if (n.attrs["aria-hidden"] === "true") return "";
  if (n.tag === "img") return n.attrs["alt"] ?? "";
  const own = n.attrs["aria-label"];
  if (own !== undefined && own.trim() !== "" && n.parent !== null) return own;
  let out = "";
  for (const c of n.children) out += typeof c === "string" ? c : ` ${textOf(c)} `;
  return out;
}

const nonEmpty = (s: string | undefined): boolean => s !== undefined && s.trim() !== "";

function byId(root: Node, id: string): Node | null {
  let found: Node | null = null;
  walk(root, (n) => {
    if (found === null && n.attrs["id"] === id) found = n;
  });
  return found;
}

function labelTextFor(root: Node, id: string): string {
  let out = "";
  walk(root, (n) => {
    if (n.tag === "label" && n.attrs["for"] === id) out += ` ${textOf(n)}`;
  });
  return out;
}

/** True when the element has an accessible name by any of the supported routes. */
function hasName(root: Node, n: Node, allowText = true): boolean {
  if (nonEmpty(n.attrs["aria-label"])) return true;
  const by = n.attrs["aria-labelledby"];
  if (nonEmpty(by)) {
    for (const id of (by as string).split(/\s+/)) {
      const target = id === "" ? null : byId(root, id);
      if (target !== null && nonEmpty(textOf({ ...target, attrs: { ...target.attrs, "aria-hidden": "false" } }))) return true;
    }
  }
  if (nonEmpty(n.attrs["title"])) return true;
  if (n.tag === "img" && nonEmpty(n.attrs["alt"])) return true;
  if (n.tag === "input") {
    const type = (n.attrs["type"] ?? "text").toLowerCase();
    if ((type === "submit" || type === "button" || type === "reset") && nonEmpty(n.attrs["value"])) return true;
    if (type === "image" && nonEmpty(n.attrs["alt"])) return true;
    const id = n.attrs["id"];
    if (nonEmpty(id) && nonEmpty(labelTextFor(root, id as string))) return true;
    for (let p = n.parent; p !== null; p = p.parent) {
      if (p.tag === "label" && nonEmpty(textOf(p))) return true;
    }
    return false;
  }
  if ((n.tag === "select" || n.tag === "textarea") ) {
    const id = n.attrs["id"];
    if (nonEmpty(id) && nonEmpty(labelTextFor(root, id as string))) return true;
    for (let p = n.parent; p !== null; p = p.parent) {
      if (p.tag === "label" && nonEmpty(textOf(p))) return true;
    }
    return false;
  }
  return allowText && nonEmpty(textOf(n));
}

function classes(n: Node): string[] {
  return (n.attrs["class"] ?? "").split(/\s+/).filter((c) => c !== "");
}

function isToggleLike(n: Node): boolean {
  if (n.tag === "input") return false;
  const role = n.attrs["role"];
  if (role === "switch" || role === "checkbox") return true;
  return classes(n).some((c) => /(^|-)(chip|toggle)$/.test(c) || /checkbox/.test(c));
}

export function scanMarkup(html: string): Violation[] {
  const root = parseMarkup(html);
  const out: Violation[] = [];
  const snippet = (n: Node): string => `<${n.tag}${n.attrs["class"] !== undefined ? ` class="${n.attrs["class"]}"` : ""}>`;

  walk(root, (n) => {
    if (hiddenFromTree(n)) return;
    const role = n.attrs["role"];
    const type = (n.attrs["type"] ?? "").toLowerCase();

    const needsName =
      n.tag === "button" ||
      (n.tag === "a" && "href" in n.attrs) ||
      (n.tag === "input" && type !== "hidden") ||
      n.tag === "select" ||
      (role !== undefined && NAMED_ROLES.has(role));
    if (needsName && !hasName(root, n)) {
      out.push({ rule: "nameless-control", tag: n.tag, detail: snippet(n) });
    }

    if (isToggleLike(n) && !("aria-pressed" in n.attrs) && !("aria-checked" in n.attrs)) {
      out.push({ rule: "toggle-state", tag: n.tag, detail: snippet(n) });
    }
    if (role === "tab" && !("aria-selected" in n.attrs)) {
      out.push({ rule: "tab-state", tag: n.tag, detail: snippet(n) });
    }
    if (n.tag !== "input" && role !== undefined && CHECKABLE_ROLES.has(role) && !("aria-checked" in n.attrs)) {
      out.push({ rule: "checkable-state", tag: n.tag, detail: snippet(n) });
    }
    if ((n.tag === "dialog" || role === "dialog") && !hasName(root, n, false)) {
      out.push({ rule: "nameless-dialog", tag: n.tag, detail: snippet(n) });
    }
  });
  return out;
}
