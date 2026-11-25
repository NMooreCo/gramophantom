// Feature: steady-floor, Property P88: the hero never says "none" while a featured record can still arrive.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { featuredPhase } from "../../../src/app/lib/featured.js";
import type { DetailState, FeaturedChoice } from "../../../src/app/lib/featured.js";

const id = fc.stringMatching(/^[a-z0-9-]{1,20}$/);
const choice: fc.Arbitrary<FeaturedChoice> = fc.oneof(
  fc.record({ kind: fc.constant("chosen" as const), id, source: fc.constantFrom("curated" as const, "voice-fallback" as const) }),
  fc.record({ kind: fc.constant("checking" as const), ids: fc.array(id, { minLength: 1, maxLength: 4 }) }),
  fc.constant({ kind: "none" as const }),
);
const detail = fc.constantFrom<DetailState>("idle", "loading", "ready", "error");

describe("P88 featuredPhase", () => {
  it("is ready exactly for a chosen record with its detail, none only when nothing more can arrive, and waiting otherwise", () => {
    fc.assert(
      fc.property(choice, fc.boolean(), detail, (c, settled, d) => {
        const phase = featuredPhase(c, settled, d);
        const ready = c.kind === "chosen" && d === "ready";
        const none = (c.kind === "chosen" && d === "error") || (c.kind === "none" && settled);
        expect(phase).toBe(ready ? "ready" : none ? "none" : "waiting");
      }),
    );
  });

  it("never says none while the crates are still loading and nothing is chosen", () => {
    fc.assert(
      fc.property(detail, (d) => {
        expect(featuredPhase({ kind: "none" }, false, d)).toBe("waiting");
      }),
    );
  });
});
