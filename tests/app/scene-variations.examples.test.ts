// scene-variations task 4.1 (Requirement 9.5): the examples not already covered elsewhere.
// Already covered, so not repeated here (see notes.md "Task 4.1"):
//  - naming rule (1.4, 1.5): tests/app/audio/variation.test.ts
//  - disabled reasons, "Another" end to end, the 1.11 refusal through the hook: tests/app/screens/useVariations.test.ts
// New here: the Default_Mix Bounce of a Project with no Variation is the frozen bytes (8.x / 6.1-6.5), a Project holding a
// Variation round-trips through export and import (6.7), and the Provenance_File does not depend on a Variation (6.6).
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { nextVariationName, writeVariation } from "../../src/app/audio/variation.js";
import { parseProjectText, serializeProject } from "../../src/app/audio/projectSchema.js";
import type { GuestEntry } from "../../src/app/audio/guestEntry.js";
import { bounce, planBounce } from "../../src/app/engine/bounce.js";
import { stemBounce } from "../../src/app/engine/stemBounce.js";
import { buildProvenanceFile } from "../../src/app/screens/SeanceTable/provenanceCompose.js";
import { prepareGuests } from "../../src/app/screens/SeanceTable/guestBounce.js";
import { digestOf, runFixtures } from "./engine/frozenRun.js";
import type { FileDigest, FrozenOutput } from "./engine/frozenRun.js";
import { fcVariationInput, projectAround } from "./variation-generators.js";
import type { VariationCase } from "./variation-generators.js";

interface Golden extends FileDigest {
  project: string;
  file: string;
}
const goldens = JSON.parse(readFileSync("tests/app/engine/frozen/bounce-goldens.json", "utf8")) as { entries: Golden[] };
const key = (o: { project: string; file: string }): string => `${o.project}/${o.file}`;
const expected = [...goldens.entries.map((g) => [key(g), g.sha256] as const)].sort();
const shaOf = (outs: readonly FrozenOutput[]): (readonly [string, string])[] => outs.map((o) => [key(o), digestOf(o.bytes).sha256] as const).sort();

/** A deterministic case for which the Variation_Module writes a Variation. */
function aVariationCase(): { c: VariationCase; scene: ReturnType<typeof writeVariation> & { ok: true } } {
  for (const c of fc.sample(fcVariationInput(), { seed: 20260101, numRuns: 40 })) {
    const out = writeVariation(c.source, c.input);
    if (out.ok) return { c, scene: out };
  }
  throw new Error("no sampled case produced a Variation");
}

describe("Default_Mix Bounce of a Project with no Variation", () => {
  let first: FrozenOutput[] = [];
  let second: FrozenOutput[] = [];

  beforeAll(async () => {
    // The real src bounce path on the Frozen_Reference's own fixture Projects (no Variation anywhere in them).
    first = await runFixtures({ bounce, planBounce, stemBounce, prepareGuests });
    // Variation code runs on an unrelated Scene, and nothing is written into any Project.
    const { c } = aVariationCase();
    writeVariation(c.source, c.input);
    writeVariation(c.source, { ...c.input, seed: c.input.seed + 1 });
    second = await runFixtures({ bounce, planBounce, stemBounce, prepareGuests });
  }, 600_000);

  it("writes the frozen golden bytes (Requirement 6.1 to 6.5)", () => {
    expect(first.length).toBeGreaterThan(0);
    expect(shaOf(first)).toEqual(expected);
  });

  it("writes the same bytes after writeVariation has run on an unrelated Scene", () => {
    expect(second.length).toBe(first.length);
    for (let i = 0; i < first.length; i++) {
      const a = first[i] as FrozenOutput;
      const b = second[i] as FrozenOutput;
      expect(key(b)).toBe(key(a));
      expect(Buffer.from(b.bytes).equals(Buffer.from(a.bytes)), `${key(a)} differs after variation code ran`).toBe(true);
    }
    expect(shaOf(second)).toEqual(expected);
  });
});

describe("a Project that holds a Variation", () => {
  it("round-trips through export and import with every stored field unchanged (Requirement 6.7)", () => {
    const samples = fc.sample(fcVariationInput(), { seed: 7, numRuns: 25 });
    let checked = 0;
    for (const c of samples) {
      const out = writeVariation(c.source, c.input);
      if (!out.ok) continue;
      const variation = { ...out.scene, name: nextVariationName(c.source, [c.source.name]) };
      const project = projectAround({
        scenes: [c.source, variation],
        song: [{ sceneIndex: 0, bars: 2 }],
        banks: c.input.banks,
        guests: c.guests,
        library: c.input.library,
        embedded: c.embedded,
      });
      const text = serializeProject(project);
      const back = parseProjectText(text, project.recordId);
      expect(back.ok, back.ok ? "" : back.message).toBe(true);
      if (!back.ok) continue;
      expect(back.project.scenes).toEqual(project.scenes);
      expect(back.project.scenes[1]).toEqual(variation);
      expect(back.project.song).toEqual(project.song);
      expect(back.project.patches).toEqual(project.patches);
      expect(serializeProject(back.project)).toBe(text);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe("Provenance_File of a Project that holds a Variation (Requirement 6.6)", () => {
  // buildProvenanceFile is pure and reachable. Its inputs are the host text, the audible Guest_Entries and their texts:
  // it takes no Scene, Song or Project, so a Variation has no way in. The records it names come from the Bounce's
  // schedule through audibleGuests, which prepareGuests calls; prepareGuests needs a fetch layer that only the frozen
  // fixtures build privately, so the end-to-end text is covered by the golden test above (the *-guest goldens).
  const host = "Title: Host\nArtist: Fixture\n\nPublic domain in the United States as of January 1, 2026. This is our reading of US law, not legal advice.\n";
  const guest: GuestEntry = { id: "g-1", title: "Guest One", artist: "Guest Artist", stems: ["voice"] };
  const texts = new Map([["g-1", "Title: Guest One\nArtist: Guest Artist\n\nPublic domain in the United States as of January 1, 2026.\n"]]);

  it("equals the host text byte for byte with no guest, and never names the Variation", () => {
    const { c, scene } = aVariationCase();
    const name = nextVariationName(c.source, [c.source.name]);
    expect(scene.ok).toBe(true);
    const text = buildProvenanceFile(host, [], texts);
    expect(text).toBe(host);
    expect(text).not.toContain(name);
    expect(text.toLowerCase()).not.toContain("variation");
  });

  it("is the same for the same audible records, with or without a Variation in the Project", () => {
    const audible = [{ entry: guest, kinds: ["voice"] }];
    const without = buildProvenanceFile(host, audible, texts);
    aVariationCase(); // the Variation exists and has been written; it is not an input of the composition
    const withVariation = buildProvenanceFile(host, audible, texts);
    expect(withVariation).toBe(without);
    expect(withVariation.toLowerCase()).not.toContain("variation");
  });
});
