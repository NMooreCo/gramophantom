// Feature: record-shop, Property 4: P21 - A locked or arriving record offers no download on the Export_Sheet
// Validates: Requirements 8.1, 8.2, 8.3, 8.5, 8.6 (R5.2)
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { exportControl, exportOffer, type RecordAnswer } from "../../src/app/lib/exportSheet";
import { lockedAnswer, selection } from "./generators";

describe("Feature: record-shop, Property 4: P21 - locked or arriving records offer nothing", () => {
  it("offers no choices and leaves the control off, whatever stems and selection hold", () => {
    fc.assert(
      fc.property(lockedAnswer, selection, (answer, selected) => {
        const offer = exportOffer(answer as RecordAnswer);
        expect(offer.choices.length).toBe(0);
        expect(exportControl(offer, selected).enabled).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("a cleared record with wav stems does offer choices", () => {
    const answer: RecordAnswer = {
      kind: "record",
      record: {
        status: "cleared",
        stems: [
          { kind: "voice", format: "wav", bytes: 1, url: "/audio/x/voice?format=wav" },
          { kind: "band", format: "wav", bytes: 1, url: "/audio/x/band?format=wav" },
        ],
      },
    };
    const offer = exportOffer(answer);
    expect(offer.choices.map((c) => c.kind)).toEqual(["voice", "band"]);
    expect(exportControl(offer, ["voice"]).enabled).toBe(true);
  });
});
