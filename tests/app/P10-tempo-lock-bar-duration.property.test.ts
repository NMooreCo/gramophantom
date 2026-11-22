import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { lockFor } from "../../src/app/audio/tempo";
import { scheduledPlaybackSeconds } from "../../src/app/audio/bars";
import { stemTempo, sessionTempo, bars, boundaryPair } from "./generators";

// Feature: record-shop, Property 1: P10 - n Bars of scheduled playback last n × 4 × 60 ÷ Session_Tempo seconds
describe("P10 tempo lock bar duration", () => {
  /** **Validates: Requirements 5.4** */
  it("n bars last n * 240 / session seconds for any stem tempo and session", () => {
    fc.assert(
      fc.property(stemTempo, sessionTempo, bars, (stem, session, n) => {
        const lock = lockFor(stem, session);
        expect(lock).not.toBeNull();
        const seconds = scheduledPlaybackSeconds(n, lock!.foldedTempo, lock!.rate);
        expect(Math.abs(seconds - (n * 240) / session)).toBeLessThanOrEqual(0.001);
      }),
      { numRuns: 200 },
    );
  });

  /** **Validates: Requirements 5.4** */
  it("holds on fold boundary pairs", () => {
    fc.assert(
      fc.property(boundaryPair, bars, ({ stem, session }, n) => {
        const lock = lockFor(stem, session);
        expect(lock).not.toBeNull();
        const seconds = scheduledPlaybackSeconds(n, lock!.foldedTempo, lock!.rate);
        expect(Math.abs(seconds - (n * 240) / session)).toBeLessThanOrEqual(0.001);
      }),
      { numRuns: 200 },
    );
  });
});
