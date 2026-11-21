// catalog:publish. Reads a manifest and its local files, and publishes the ones the Policy allows.
// Prints each refused file with its reason. Exit 1 if any file or the whole manifest was refused.

import { currentUsWideDate } from "../clock.js";
import { publish } from "../publisher.js";
import { isEntryPoint, main, parseFlags } from "./common.js";
import type { CliEnv } from "./common.js";

export async function runPublish(argv: string[], env: CliEnv): Promise<number> {
  const flags = parseFlags(argv);
  if ("error" in flags) {
    env.err(flags.error);
    return 1;
  }
  const manifestPath = flags.positionals[0];
  if (manifestPath === undefined) {
    env.err("usage: npm run catalog:publish -- <manifest.json> [--remote]");
    return 1;
  }
  const text = await env.readText(manifestPath);
  if (text === null) {
    env.err(`cannot read ${manifestPath}`);
    return 1;
  }
  let manifest: unknown;
  try {
    manifest = JSON.parse(text);
  } catch (e) {
    env.err(`${manifestPath} is not valid JSON: ${e instanceof Error ? e.message : "syntax error"}`);
    return 1;
  }
  const date = currentUsWideDate(env.now());
  if (date === null) {
    env.err("the clock gave no usable date. Nothing was published.");
    return 1;
  }

  const report = await publish(manifest, { readFile: (p) => env.readBytes(p) }, env.db, env.bucket, date);
  if (report.manifestRefused !== undefined) {
    env.err(`manifest refused: ${report.manifestRefused}`);
    return 1;
  }
  env.out(`Published ${report.accepted.length} file(s), refused ${report.refused.length}.`);
  for (const r of report.refused) env.err(`refused ${r.side} ${r.kind}: ${r.reason}`);
  return report.refused.length > 0 ? 1 : 0;
}

if (isEntryPoint(import.meta.url)) {
  await main(runPublish);
}
