// Feature: first-load, Property P86: a lazy route loader runs once and retries after a failure.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { lazyOnce } from "../../../src/app/lib/lazyOnce.js";

type Step = "call" | "resolve" | "reject";

interface Run {
  promise: Promise<number>;
  resolve: (v: number) => void;
  reject: (e: unknown) => void;
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe("P86 lazyOnce", () => {
  it("runs the loader again only after the previous run rejected, and returns the current run otherwise", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom<Step>("call", "resolve", "reject"), { maxLength: 30 }), async (steps) => {
        const runs: Run[] = [];
        const load = lazyOnce(() => {
          let resolve!: (v: number) => void;
          let reject!: (e: unknown) => void;
          const promise = new Promise<number>((res, rej) => {
            resolve = res;
            reject = rej;
          });
          promise.catch(() => undefined);
          runs.push({ promise, resolve, reject });
          return promise;
        });
        // The model: no run, a pending run or a resolved run.
        let state: "idle" | "pending" | "resolved" = "idle";
        let expectedRuns = 0;
        for (const step of steps) {
          if (step === "call") {
            const p = load();
            p.catch(() => undefined);
            if (state === "idle") {
              expectedRuns++;
              state = "pending";
            }
            expect(runs.length).toBe(expectedRuns);
            expect(p).toBe(runs[runs.length - 1]?.promise);
          } else if (state === "pending") {
            const run = runs[runs.length - 1] as Run;
            if (step === "resolve") {
              run.resolve(runs.length);
              state = "resolved";
            } else {
              run.reject(new Error("chunk failed"));
              state = "idle";
            }
            await flush();
          }
          // peek gives the resolved value once there is one, and nothing before.
          expect(load.peek()).toBe(state === "resolved" ? runs.length : undefined);
        }
        expect(runs.length).toBe(expectedRuns);
      }),
      { numRuns: 200 },
    );
  });
});
