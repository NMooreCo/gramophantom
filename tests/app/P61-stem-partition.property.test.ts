// P61: The stem partition (the-program R21.15).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { scheduleSong } from "../../src/app/audio/bounceSchedule.js";
import { partitionEvents, trackOfEvent } from "../../src/app/audio/stemPartition.js";
import { projectFile } from "./generators.js";

describe("P61 stem partition", () => {
  it("P61: the per-Track lists hold every event exactly once, each only of its own Track", () => {
    // **Validates: Requirements 21.4, 21.5, 21.6, 21.15**
    fc.assert(
      fc.property(projectFile(), (p) => {
        const { events } = scheduleSong(p.song, p.scenes, p.tempo, { banks: p.banks });
        const parts = partitionEvents(events);
        const union = [...parts.values()].flat();
        expect(union.length).toBe(events.length);
        const seen = new Set<object>();
        for (const [track, list] of parts) {
          for (const e of list) {
            expect(trackOfEvent(e)).toBe(track);
            expect(seen.has(e)).toBe(false);
            seen.add(e);
          }
        }
        for (const e of events) expect(seen.has(e)).toBe(true);
      }),
      { numRuns: 100 },
    );
  }, 60_000);
});
