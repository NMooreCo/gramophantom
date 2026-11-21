// catalog:import. Reads a catalog file, validates it, and writes it to D1 through the importer.
// Exit 1 on a JSON syntax error, a validation error, a blocked withdraw or a null date.

import { parseBio } from "../bios.js";
import type { Bio } from "../bios.js";
import { currentUsWideDate } from "../clock.js";
import { loadExisting, planImport, applyImport } from "../importer.js";
import { validateCatalogFile } from "../validator.js";
import { isEntryPoint, main, parseFlags } from "./common.js";
import type { CliEnv } from "./common.js";

export const DEFAULT_CATALOG = "data/catalog/launch-catalog.json";

export async function runImport(argv: string[], env: CliEnv): Promise<number> {
  const flags = parseFlags(argv);
  if ("error" in flags) {
    env.err(flags.error);
    return 1;
  }
  const catalogPath = flags.positionals[0] ?? DEFAULT_CATALOG;

  const text = await env.readText(catalogPath);
  if (text === null) {
    env.err(`cannot read ${catalogPath}`);
    return 1;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    env.err(`${catalogPath} is not valid JSON: ${e instanceof Error ? e.message : "syntax error"}`);
    return 1;
  }

  const validation = validateCatalogFile(parsed);
  if (!validation.ok) {
    for (const error of validation.errors) env.err(`${error.path}: ${error.message}`);
    env.err(`${validation.errors.length} validation error(s). Nothing was written.`);
    return 1;
  }
  for (const warning of validation.warnings) env.out(`warning: ${warning}`);

  const biosDir = catalogPath.replace(/[^/\\]*$/, "") + "bios/";
  const bios = new Map<string, Bio>();
  for (const disc of validation.file.discs) {
    for (const side of disc.sides) {
      const source = await env.readText(`${biosDir}${side.id}.md`);
      const bio = source === null ? null : parseBio(source);
      if (bio !== null) bios.set(side.id, bio);
    }
  }

  const date = currentUsWideDate(env.now());
  if (date === null) {
    env.err("the clock gave no usable date. Nothing was written.");
    return 1;
  }

  const existing = await loadExisting(env.db);
  const plan = planImport(validation.file, bios, existing, date, { withdrawMissing: flags.withdrawMissing });
  if (plan.blocked !== null) {
    env.err("These sides are in the database but not in the file. Nothing was written. Use --withdraw-missing to withdraw them:");
    for (const id of plan.blocked.wouldWithdraw) env.err(`  ${id}`);
    return 1;
  }
  await applyImport(env.db, plan);

  const c = plan.counts;
  env.out(
    `Imported for ${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}: ` +
      `inserted ${c.inserted}, updated ${c.updated}, unchanged ${c.unchanged}, withdrawn ${c.withdrawn}, ` +
      `cleared ${c.cleared}, locked ${c.locked}`,
  );
  return 0;
}

if (isEntryPoint(import.meta.url)) {
  await main(runImport);
}
