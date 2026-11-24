import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** One package in the dependency tree, with its license read from its package.json. */
export interface LicenseNode {
  name?: string;
  version?: string;
  license?: unknown;
  licenses?: unknown;
  dependencies?: Record<string, LicenseNode>;
}

export interface LicenseFinding {
  name: string;
  version: string;
  license: string;
  reason: "banned" | "empty" | "missing";
}

const BANNED = /\b(?:AGPL|LGPL|GPL)\b/i;

export interface LicenseException {
  /** The exact license string recorded when the exception was made. A different string is flagged again. */
  license: string;
  reason: string;
}

const SHARP_REASON = "accepted by owner: dev-time tooling via miniflare, not in the bundle";

/** Exact package names allowed despite a banned license. See .kiro/specs/record-shop/license-notes.md. */
export const ALLOWED_EXCEPTIONS: Readonly<Record<string, LicenseException>> = {
  "@img/sharp-win32-x64": { license: "Apache-2.0 AND LGPL-3.0-or-later", reason: SHARP_REASON },
  "@img/sharp-wasm32": { license: "Apache-2.0 AND LGPL-3.0-or-later AND MIT", reason: SHARP_REASON },
};

export interface AllowedFinding extends LicenseFinding {
  exceptionReason: string;
}

/** Splits findings into those still failing and those covered by an exact-match exception. */
export function applyExceptions(
  findings: LicenseFinding[],
  exceptions: Readonly<Record<string, LicenseException>> = ALLOWED_EXCEPTIONS,
): { failing: LicenseFinding[]; allowed: AllowedFinding[] } {
  const failing: LicenseFinding[] = [];
  const allowed: AllowedFinding[] = [];
  for (const f of findings) {
    const ex = Object.hasOwn(exceptions, f.name) ? exceptions[f.name] : undefined;
    if (f.reason === "banned" && ex && ex.license === f.license) allowed.push({ ...f, exceptionReason: ex.reason });
    else failing.push(f);
  }
  return { failing, allowed };
}

function licenseText(node: LicenseNode): string | undefined {
  const raw = node.license ?? node.licenses;
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    return raw.map((r) => (typeof r === "string" ? r : String((r as { type?: unknown })?.type ?? ""))).join(" OR ");
  }
  if (typeof raw === "object") return String((raw as { type?: unknown }).type ?? "");
  return String(raw);
}

/** Walks the tree and reports packages whose license is GPL, LGPL, AGPL, empty or missing. */
export function findBannedLicenses(tree: LicenseNode): LicenseFinding[] {
  const findings: LicenseFinding[] = [];
  const seen = new Set<string>();

  const visit = (node: LicenseNode, fallbackName: string, isRoot: boolean): void => {
    const name = node.name ?? fallbackName;
    const version = node.version ?? "";
    const key = `${name}@${version}`;
    if (!isRoot && !seen.has(key)) {
      seen.add(key);
      const text = licenseText(node);
      if (text === undefined) findings.push({ name, version, license: "", reason: "missing" });
      else if (text.trim() === "") findings.push({ name, version, license: text, reason: "empty" });
      else if (BANNED.test(text)) findings.push({ name, version, license: text, reason: "banned" });
    }
    for (const [childName, child] of Object.entries(node.dependencies ?? {})) {
      visit(child, childName, false);
    }
  };

  visit(tree, tree.name ?? "root", true);
  return findings;
}

interface NpmNode {
  version?: string;
  missing?: boolean;
  dependencies?: Record<string, NpmNode>;
}

function readLicense(name: string, fromDir: string, root: string): Record<string, unknown> | undefined {
  let dir = fromDir;
  for (;;) {
    const file = join(dir, "node_modules", name, "package.json");
    if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    if (dir === root || dirname(dir) === dir) return undefined;
    dir = dirname(dir);
  }
}

/** Adds each package's license field from its package.json to the `npm ls` tree. */
function enrich(deps: Record<string, NpmNode> | undefined, dir: string, root: string): Record<string, LicenseNode> {
  const out: Record<string, LicenseNode> = {};
  for (const [name, node] of Object.entries(deps ?? {})) {
    if (node.missing) continue; // optional package not installed on this platform
    const pkg = readLicense(name, dir, root);
    if (!pkg) continue; // optional or peer package that is not installed
    const pkgDir = join(dir, "node_modules", name);
    const child: LicenseNode = { name, version: node.version ?? "" };
    if ("license" in pkg) child.license = pkg.license;
    else if ("licenses" in pkg) child.licenses = pkg.licenses;
    child.dependencies = enrich(node.dependencies, existsSync(pkgDir) ? pkgDir : dir, root);
    out[name] = child;
  }
  return out;
}

/** The four typefaces ship in npm wrappers whose LICENSE file holds the font's own license. */
export const TYPEFACE_PACKAGES = [
  "@fontsource-variable/bodoni-moda",
  "@fontsource/big-shoulders-display",
  "@fontsource/atkinson-hyperlegible",
  "@fontsource/ibm-plex-mono",
] as const;

export const OFL_NAME = "SIL Open Font License";

/** Returns "SIL Open Font License" when the LICENSE text is the OFL, otherwise undefined. */
export function typefaceLicense(licenseText: string): string | undefined {
  return /SIL\s+OPEN\s+FONT\s+LICENSE/i.test(licenseText) ? OFL_NAME : undefined;
}

/** Reads each typeface's LICENSE file, prints it, and returns the packages that are not OFL. */
function checkTypefaces(root: string): string[] {
  const bad: string[] = [];
  for (const name of TYPEFACE_PACKAGES) {
    const file = join(root, "node_modules", name, "LICENSE");
    const text = existsSync(file) ? readFileSync(file, "utf8") : "";
    const license = typefaceLicense(text);
    if (license) console.log(`typeface: ${name} license="${license}" (read from LICENSE)`);
    else bad.push(name);
  }
  return bad;
}

function main(): void {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const badTypefaces = checkTypefaces(root);
  for (const name of badTypefaces) console.error(`missing: ${name} LICENSE is absent or is not the SIL Open Font License`);
  if (badTypefaces.length > 0) process.exit(1);
  let json: string;
  try {
    json = execSync("npm ls --all --json", { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  } catch (error) {
    // npm ls exits non-zero for extraneous or invalid entries but still prints the tree.
    const out = (error as { stdout?: string }).stdout;
    if (!out) throw error;
    json = out;
  }
  const npmTree = JSON.parse(json) as NpmNode & { name?: string };
  const tree: LicenseNode = { name: npmTree.name ?? "root", dependencies: enrich(npmTree.dependencies, root, root) };
  const { failing: findings, allowed } = applyExceptions(findBannedLicenses(tree));
  for (const a of allowed) {
    console.log(`allowed exception: ${a.name}@${a.version} license="${a.license}" (${a.exceptionReason})`);
  }
  if (findings.length === 0) {
    console.log("check:licenses: no GPL, LGPL, AGPL, empty or missing licenses found, apart from the allowed exceptions above.");
    return;
  }
  for (const f of findings) console.error(`${f.reason}: ${f.name}@${f.version} license="${f.license}"`);
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
