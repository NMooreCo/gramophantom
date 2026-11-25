// One-off: captures the song-builder (schema version 1) starter as golden fixtures for the-program's
// migration tests. Fixed inputs only: no clock, no random. Run with `npx tsx scripts/capture-v1-fixtures.ts`.
import { writeFileSync } from "node:fs";
import { buildStarter } from "../src/app/audio/starter.ts";
import { serializeProject } from "../src/app/audio/projectSchema.ts";
import type { ProjectFile } from "../src/app/audio/projectSchema.ts";
import { scheduleSong } from "../src/app/audio/bounceSchedule.ts";
import { FACTORY_PRESETS } from "../src/app/audio/factoryPresets.ts";

const starter = buildStarter({
  recordKey: { tonic: 7, mode: "major", cents: 0 },
  tempo: 92,
  phrase: { start: 18.4, end: 20.0 },
  stems: [
    { kind: "voice", greyed: false },
    { kind: "band", greyed: false },
    { kind: "instrument-cornet", greyed: false },
    { kind: "original", greyed: false },
  ],
});
const scenes = [...starter.scenes, null, null, null, null];
const project = {
  format: "gramophantom-project",
  schemaVersion: 1,
  recordId: "fixture-record",
  tempo: 92,
  scenes,
  song: starter.song,
  patches: [],
} as unknown as ProjectFile;
const used = new Set(scenes.flatMap((s) => (s === null ? [] : s.parts.map((p) => p.patchId))));
for (const id of used) {
  if (!FACTORY_PRESETS.some((f) => f.id === id)) throw new Error(`starter used a non-factory patch ${id}`);
}
const out = "tests/app/fixtures/";
writeFileSync(out + "v1-starter-project.json", JSON.stringify(project, null, 2) + "\n");
writeFileSync(out + "v1-starter-file.json", serializeProject(project) + "\n");
writeFileSync(out + "v1-starter-schedule.json", JSON.stringify(scheduleSong(starter.song, scenes, 92), null, 2) + "\n");
console.log("wrote v1 fixtures");
