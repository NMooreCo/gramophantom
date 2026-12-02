// P127 - Property 9: a body over the cap is refused with 413 without reading past the cap.
// A streamed body counts the bytes the reader actually pulls. Over the cap: the answer is "too-large"
// (413 through POST) and the pulled bytes stay within the cap plus the one chunk that crossed it.
// Within the cap: every byte is pulled and returned.
// Validates: Requirements 2.2, 11.7

import { env } from "cloudflare:workers";
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_SONG_BYTES, readCapped } from "../../src/worker/routes/songs.js";
import { call, makeWorker } from "./harness.js";

const worker = makeWorker();

const MAX_CHUNK = 70_000;

/** A stream that hands out one chunk per pull (no read-ahead) and counts the bytes pulled. */
function counted(sizes: readonly number[]): { stream: ReadableStream<Uint8Array>; pulled: { n: number } } {
  const pulled = { n: 0 };
  let i = 0;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (i >= sizes.length) return controller.close();
        const size = sizes[i++]!;
        pulled.n += size;
        controller.enqueue(new Uint8Array(size).fill(97));
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, pulled };
}

const chunkSize = fc.integer({ min: 1, max: MAX_CHUNK });

/** Chunk lists whose total is over the cap, including totals of exactly cap + 1. */
const overCap = fc
  .tuple(fc.array(chunkSize, { maxLength: 12 }), fc.constantFrom(0, 0, 1, 5_000), fc.array(chunkSize, { maxLength: 40 }))
  .map(([head, extra, tail]) => {
    const sizes = [...head];
    const sum = sizes.reduce((a, b) => a + b, 0);
    let need = MAX_SONG_BYTES + 1 + extra - sum;
    while (need > 0) {
      const c = Math.min(need, MAX_CHUNK);
      sizes.push(c);
      need -= c;
    }
    return [...sizes, ...tail];
  });

/** Chunk lists whose total is within the cap, including totals of exactly the cap and empty. */
const withinCap = fc.oneof(
  fc.array(chunkSize, { maxLength: 10 }).filter((s) => s.reduce((a, b) => a + b, 0) <= MAX_SONG_BYTES),
  fc.constantFrom(0, 1, 2, 3).map((k) => {
    const sizes: number[] = [];
    let left = MAX_SONG_BYTES - k;
    while (left > 0) {
      const c = Math.min(left, MAX_CHUNK);
      sizes.push(c);
      left -= c;
    }
    return sizes;
  }),
);

const total = (s: readonly number[]): number => s.reduce((a, b) => a + b, 0);

describe("P127 readCapped size cap", () => {
  it("refuses a body over the cap without pulling more than the cap plus one chunk", async () => {
    await fc.assert(
      fc.asyncProperty(overCap, async (sizes) => {
        const { stream, pulled } = counted(sizes);
        expect(await readCapped(stream, MAX_SONG_BYTES)).toBe("too-large");
        expect(pulled.n).toBeLessThanOrEqual(MAX_SONG_BYTES + Math.max(...sizes));
        expect(pulled.n).toBeLessThan(total(sizes) + 1);
        // It stopped at the crossing chunk: the bytes before the last pulled chunk were within the cap.
        expect(pulled.n).toBeGreaterThan(MAX_SONG_BYTES);
      }),
      { numRuns: 100 },
    );
  });

  it("reads a body within the cap in full", async () => {
    await fc.assert(
      fc.asyncProperty(withinCap, async (sizes) => {
        const { stream, pulled } = counted(sizes);
        const text = await readCapped(stream, MAX_SONG_BYTES);
        expect(text).toBe("a".repeat(total(sizes)));
        expect(pulled.n).toBe(total(sizes));
      }),
      { numRuns: 100 },
    );
  });
});

describe("P127 POST /api/songs size cap", () => {
  beforeEach(async () => {
    await env.DB.batch([env.DB.prepare("DELETE FROM song_rate_limits"), env.DB.prepare("DELETE FROM song_daily_counts")]);
  });

  const post = (stream: ReadableStream<Uint8Array>): Promise<Response> =>
    call(
      worker,
      "/api/songs",
      {
        method: "POST",
        headers: { "content-type": "application/json", "CF-Connecting-IP": "203.0.113.50" },
        body: stream,
        duplex: "half",
      } as RequestInit,
      env,
    );

  it("answers 413 to a streamed body over the cap and stops pulling near the cap", async () => {
    await fc.assert(
      fc.asyncProperty(overCap, async (sizes) => {
        await env.DB.prepare("DELETE FROM song_rate_limits").run();
        const { stream, pulled } = counted(sizes);
        const res = await post(stream);
        expect(res.status).toBe(413);
        expect(pulled.n).toBeLessThanOrEqual(MAX_SONG_BYTES + Math.max(...sizes));
      }),
      { numRuns: 20 },
    );
  });

  it("does not answer 413 to a streamed body within the cap, and reads all of it", async () => {
    await fc.assert(
      fc.asyncProperty(withinCap, async (sizes) => {
        await env.DB.prepare("DELETE FROM song_rate_limits").run();
        const { stream, pulled } = counted(sizes);
        const res = await post(stream);
        expect(res.status).not.toBe(413);
        expect(pulled.n).toBe(total(sizes));
      }),
      { numRuns: 20 },
    );
  });
});
