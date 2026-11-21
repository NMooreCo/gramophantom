// Feature: catalog-api, Property 3: P11 - A cleared, visible record's provenance file names its facts
// Requirement tags: R5.1, R2.4
// Validates: Requirements 10.3, 10.5, 10.6, 10.7, 10.12
//
// Pure: provenance.ts and policy.ts only. The route that serves the file is covered by an
// example test in workerd (task 7.9).

import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { calendarToText } from "../../src/catalog/d1-mapping.js";
import policy from "../../src/catalog/policy.js";
import { buildProvenance, renderProvenanceText } from "../../src/catalog/provenance.js";
import { ARCHIVE_CREDIT_TEXT } from "../../src/catalog/types.js";
import { catalogFile, catalogToStored, stemRow, usWideDate } from "./generators.js";

describe("P11: a cleared, visible record's provenance file names its facts", () => {
  it("contains every fact the requirement lists, exactly as stored", () => {
    let checked = 0;
    let checkedMild = 0;
    fc.assert(
      fc.property(
        catalogFile({ facts: "complete", ratings: ["none", "mild"] }),
        usWideDate,
        fc.array(stemRow("placeholder"), { maxLength: 4 }),
        (file, date, stems) => {
          for (const catalogDisc of file.discs) {
            const disc = catalogToStored(catalogDisc);
            const assessment = policy.assessDisc({ ok: true, value: disc }, date);
            for (const [i, side] of disc.sides.entries()) {
              const a = assessment.sides[i]!;
              const allowed = policy.decideProvenance(a);
              if (!allowed.allow) continue; // not cleared on this date, so there is no provenance file
              checked++;

              const sideStems = stems.map((s) => ({ ...s, sideId: side.id, r2Key: `${side.id}/${s.kind}.${s.format}` }));
              const data = buildProvenance(disc, side, allowed.value.gate, sideStems, date);
              const text = renderProvenanceText(data);
              const gate = allowed.value.gate;

              // Names and facts, exactly as stored.
              expect(text).toContain(side.performers);
              expect(text).toContain(side.title);
              expect(text).toContain(String(disc.issueYear!.value));
              expect(text).toContain(side.sourceUrl!.value);
              expect(text).toContain(ARCHIVE_CREDIT_TEXT);
              expect(text).toContain(side.credit);
              for (const player of side.personnel) expect(text).toContain(player);
              for (const composer of side.song.composers) expect(text).toContain(composer);
              for (const e of [...disc.issueEvidence, ...side.songEvidence]) {
                expect(text).toContain(e.url);
                expect(text).toContain(e.quote);
                expect(text).toContain(e.kind);
              }
              if (disc.issueNotes !== null) expect(text).toContain(disc.issueNotes);
              if (side.songNotes !== null) expect(text).toContain(side.songNotes);
              if (disc.label !== null) expect(text).toContain(disc.label);
              if (disc.catalogNumber !== null) expect(text).toContain(disc.catalogNumber);
              if (side.recorded !== null) expect(text).toContain(side.recorded);

              // The rule applied to the recording and to the song, each with its end date.
              expect(gate.recordingRule).not.toBeNull();
              expect(gate.songRule).not.toBeNull();
              expect(text).toContain(`Recording rule: ${gate.recordingRule!.rule}`);
              expect(text).toContain(`free on ${calendarToText(gate.recordingRule!.freeOn!)}`);
              expect(text).toContain(`Song rule: ${gate.songRule!.rule}`);
              expect(text).toContain(`free on ${calendarToText(gate.songRule!.freeOn!)}`);
              expect(text).toContain(gate.reason);

              // The closing note, with the date evaluated.
              const closing = `Public domain in the United States as of ${calendarToText(date)} under the rules above. Other countries may still protect the song. This is our reading of US law, not legal advice.`;
              expect(text.trimEnd().endsWith(closing)).toBe(true);
              expect(text).toContain(`Date evaluated: ${calendarToText(date)}`);

              // The content note appears exactly when the rating is mild.
              if (side.rating === "mild" && side.contentNote !== null) {
                checkedMild++;
                expect(text).toContain(`Content note: ${side.contentNote}`);
              }
              if (side.rating === "none") expect(text).not.toContain("Content note:");

              // Published stems list their model, version and settings. Withheld stems are left out.
              expect(data.stems).toHaveLength(sideStems.filter((s) => s.status === "published").length);
              for (const s of sideStems.filter((x) => x.status === "published")) {
                expect(text).toContain(`${s.kind}.${s.format}`);
                if (s.model !== null) expect(text).toContain(s.model);
                if (s.modelVersion !== null) expect(text).toContain(s.modelVersion);
                expect(text).toContain(JSON.stringify(s.settings));
              }

              // No image, photo or logo link.
              expect(text).not.toMatch(/<img|!\[/i);
              expect(JSON.stringify(data)).not.toMatch(/<img|!\[/i);

              // The JSON form carries the same facts.
              const json = JSON.parse(JSON.stringify(data)) as typeof data;
              expect(json).toEqual(data);
              expect(json.title).toBe(side.title);
              expect(json.artist).toBe(side.performers);
              expect(json.issueYear).toBe(disc.issueYear!.value);
              expect(json.transferCredit).toEqual({ text: ARCHIVE_CREDIT_TEXT, url: side.sourceUrl!.value });
              expect(json.artistCredit).toBe(side.credit);
              expect(json.dateEvaluated).toBe(calendarToText(date));
              expect(json.closingNote).toBe(closing);
            }
          }
        },
      ),
      { numRuns: 150 },
    );
    // Guard against a vacuous pass: the generators must reach cleared, visible sides.
    expect(checked).toBeGreaterThan(20);
    expect(checkedMild).toBeGreaterThan(0);
  });
});
