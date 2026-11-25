// One-off (mixing-desk task 1.1): runs the Frozen_Reference (tests/app/engine/frozen/) on the fixture Projects
// and writes bounce-goldens.json and frozen-manifest.json next to it. No real AudioContext, no clock, no random.
// Run once with `npx tsx scripts/capture-bounce-goldens.ts`. The files it writes are never edited afterwards.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

// The fixture runner needs the DOM audio types, which tsconfig.cli.json does not load (the app's own tsconfig checks
// it). It is imported through a variable path, so this script typechecks under tsconfig.cli.json and tsx still runs it.
interface FrozenRunModule {
  BLOCK_BYTES: number;
  digestOf(bytes: Uint8Array): { bytes: number; sha256: string; blocks: string };
  runFrozenFixtures(): Promise<{ project: string; file: string; bytes: Uint8Array }[]>;
}
const RUNNER = "../tests/app/engine/frozenRun.ts";
const { BLOCK_BYTES, digestOf, runFrozenFixtures } = (await import(RUNNER)) as FrozenRunModule;

const DIR = "tests/app/engine/frozen";
const FROZEN_FILES = ["bounceFrozen.ts", "stemBounceFrozen.ts", "guestProvenanceFrozen.ts", "guestBounceFrozen.ts"];

// Hashes are taken over the text with CRLF turned into LF, so a Windows checkout with autocrlf matches a Linux one.
const textHash = (path: string): string => createHash("sha256").update(readFileSync(path, "utf8").replace(/\r\n/g, "\n")).digest("hex");

const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const manifest = {
  format: "gramophantom-frozen-manifest",
  note: "The commit the Frozen_Reference was copied from, and the SHA-256 of each file (line endings read as LF).",
  commit,
  files: Object.fromEntries(FROZEN_FILES.map((f) => [f, textHash(`${DIR}/${f}`)])),
};
writeFileSync(`${DIR}/frozen-manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

const outputs = await runFrozenFixtures();
const goldens = {
  format: "gramophantom-bounce-goldens",
  note: "SHA-256 of the bytes the frozen Bounce, Scene Bounce, Stem_Bounce and guest preparation write for each fixture Project. `blocks` holds the first 8 hex digits of the SHA-256 of every block of blockBytes bytes.",
  blockBytes: BLOCK_BYTES,
  entries: outputs.map((o) => ({ project: o.project, file: o.file, ...digestOf(o.bytes) })),
};
writeFileSync(`${DIR}/bounce-goldens.json`, `${JSON.stringify(goldens, null, 2)}\n`, "utf8");
console.log(`commit ${commit}`);
console.log(`wrote ${FROZEN_FILES.length} manifest hashes and ${goldens.entries.length} goldens`);
for (const e of goldens.entries) console.log(`${e.project}/${e.file} ${e.bytes} bytes ${e.sha256}`);
