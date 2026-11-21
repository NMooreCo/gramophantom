// catalog:queue. Writes pipeline/queue.json from D1. The file holds no timestamp, so
// two runs on unchanged data give identical bytes.

import { currentUsWideDate } from "../clock.js";
import { buildQueue, renderQueue } from "../queue.js";
import { loadDiscs, loadStemsBySide } from "../store.js";
import { isEntryPoint, main, parseFlags } from "./common.js";
import type { CliEnv } from "./common.js";

export const QUEUE_PATH = "pipeline/queue.json";

export async function runQueue(argv: string[], env: CliEnv): Promise<number> {
  const flags = parseFlags(argv);
  if ("error" in flags) {
    env.err(flags.error);
    return 1;
  }
  const date = currentUsWideDate(env.now());
  if (date === null) {
    env.err("the clock gave no usable date. Nothing was written.");
    return 1;
  }
  const discs = await loadDiscs(env.db);
  const stems = await loadStemsBySide(env.db);
  const queue = buildQueue(discs, stems, date);
  await env.writeText(QUEUE_PATH, renderQueue(queue));
  env.out(`Wrote ${QUEUE_PATH}: ${queue.separate.length} to separate, ${queue.transcripts.length} transcripts.`);
  return 0;
}

if (isEntryPoint(import.meta.url)) {
  await main(runQueue);
}
