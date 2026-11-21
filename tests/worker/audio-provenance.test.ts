import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { brokenDb, call, countingBytes, envWith, expectRefusal, headersOf, makeWorker, seedStem } from "./harness.js";
import { HIDDEN, ISSUE_NOTE, MILD_NOTE, seedShop } from "./shop.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const worker = makeWorker();
const SIZE = 100;
const bytes = countingBytes(SIZE);
const bodyBytes = async (r: Response): Promise<number[]> => Array.from(new Uint8Array(await r.arrayBuffer()));

/** An R2 stand-in whose every method throws. */
const brokenBucket = new Proxy(
  {},
  {
    get() {
      return () => {
        throw new Error("R2 is down");
      };
    },
  },
) as unknown as R2Bucket;

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await seedShop();
  await seedStem({ sideId: "cl-a-1", kind: "voice", format: "mp3", bytes });
  await seedStem({ sideId: "cl-a-1", kind: "voice", format: "wav", bytes: countingBytes(40) });
  await seedStem({ sideId: "cl-a-1", kind: "band", format: "mp3", bytes, status: "withheld" });
  await seedStem({ sideId: "cl-a-1", kind: "instrument-banjo", format: "mp3", bytes });
  await seedStem({ sideId: "ar-c-1", kind: "voice", format: "mp3", bytes });
  await seedStem({ sideId: "hd-p-1", kind: "voice", format: "mp3", bytes });
  await seedStem({ sideId: "hd-w-1", kind: "voice", format: "mp3", bytes });
  await seedStem({ sideId: "lk-n-1", kind: "voice", format: "mp3", bytes });
});

describe("Audio_Route: allowed requests", () => {
  it("serves the whole stem with the mp3 default, headers and exact bytes", async () => {
    const res = await call(worker, "/audio/cl-a-1/voice");
    expect(res.status).toBe(200);
    expect(headersOf(res)).toEqual({
      "accept-ranges": "bytes",
      "cache-control": "no-store",
      "content-length": String(SIZE),
      "content-type": "audio/mpeg",
      "x-content-type-options": "nosniff",
    });
    expect(await bodyBytes(res)).toEqual(Array.from(bytes));
  });

  it("serves wav when asked, and the instrument kinds", async () => {
    const wav = await call(worker, "/audio/cl-a-1/voice?format=wav");
    expect(wav.status).toBe(200);
    expect(wav.headers.get("content-type")).toBe("audio/wav");
    expect(wav.headers.get("content-length")).toBe("40");
    expect((await call(worker, "/audio/cl-a-1/instrument-banjo?format=mp3")).status).toBe(200);
  });

  it("answers a Range request with 206, Content-Range and only the requested bytes", async () => {
    const res = await call(worker, "/audio/cl-a-1/voice", { headers: { range: "bytes=10-19" } });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe(`bytes 10-19/${SIZE}`);
    expect(res.headers.get("content-length")).toBe("10");
    expect(res.headers.get("accept-ranges")).toBe("bytes");
    expect(await bodyBytes(res)).toEqual(Array.from(bytes.slice(10, 20)));
  });

  it("handles open-ended and suffix ranges", async () => {
    const open = await call(worker, "/audio/cl-a-1/voice", { headers: { range: "bytes=90-" } });
    expect(open.status).toBe(206);
    expect(open.headers.get("content-range")).toBe(`bytes 90-99/${SIZE}`);
    expect(await bodyBytes(open)).toEqual(Array.from(bytes.slice(90)));
    const suffix = await call(worker, "/audio/cl-a-1/voice", { headers: { range: "bytes=-5" } });
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get("content-range")).toBe(`bytes 95-99/${SIZE}`);
    expect(await bodyBytes(suffix)).toEqual(Array.from(bytes.slice(95)));
  });

  it("answers 416 with Content-Range */size when the range cannot be satisfied", async () => {
    for (const range of ["bytes=100-", "bytes=500-600", "bytes=-0"]) {
      const res = await call(worker, "/audio/cl-a-1/voice", { headers: { range } });
      expect(res.status, range).toBe(416);
      expect(res.headers.get("content-range")).toBe(`bytes */${SIZE}`);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("accept-ranges")).toBe("bytes");
    }
  });

  it("ignores a malformed or multiple Range header and sends the whole stem", async () => {
    for (const range of ["bytes=abc", "items=0-5", "bytes=0-1,5-6"]) {
      const res = await call(worker, "/audio/cl-a-1/voice", { headers: { range } });
      expect(res.status, range).toBe(200);
      expect(res.headers.get("content-length")).toBe(String(SIZE));
    }
  });
});

describe("Audio_Route: HEAD", () => {
  it("sends the same status and headers as GET, with no body, for full, partial and unsatisfiable requests", async () => {
    for (const range of [undefined, "bytes=10-19", "bytes=-5", "bytes=100-"]) {
      const init = range === undefined ? undefined : { headers: { range } };
      const get = await call(worker, "/audio/cl-a-1/voice", init);
      const head = await call(worker, "/audio/cl-a-1/voice", { ...init, method: "HEAD" });
      expect(head.status, String(range)).toBe(get.status);
      expect(headersOf(head), String(range)).toEqual(headersOf(get));
      expect(await head.text()).toBe("");
      await get.arrayBuffer();
    }
  });

  // The pinned finding: workerd keeps an explicit Content-Length on a bodiless HEAD response,
  // for an allowed stem and for the Refusal alike, so neither header set had to change.
  it("keeps Content-Length on an allowed HEAD and on a refused HEAD", async () => {
    const allowed = await call(worker, "/audio/cl-a-1/voice", { method: "HEAD" });
    expect(allowed.headers.get("content-length")).toBe(String(SIZE));
    const refused = await call(worker, "/audio/hd-p-1/voice", { method: "HEAD" });
    const refusedGet = await call(worker, "/audio/hd-p-1/voice");
    expect(refused.headers.get("content-length")).toBe("21");
    expect(headersOf(refused)).toEqual(headersOf(refusedGet));
    await refusedGet.text();
  });

  it("runs the same checks as GET: a refused HEAD is the Refusal without a body", async () => {
    for (const id of ["hd-p-1", "hd-w-1", "lk-n-1", "ar-c-1", "no-such-side"]) {
      await expectRefusal(await call(worker, `/audio/${id}/voice`, { method: "HEAD" }), "HEAD");
    }
  });
});

describe("Audio_Route: refusals", () => {
  it("gives the one Refusal for hidden, withdrawn, locked, arriving and unknown sides", async () => {
    for (const id of [...HIDDEN, "ar-c-1", "ar-e-1", "no-such-side", "Bad_Id!"]) {
      await expectRefusal(await call(worker, `/audio/${id}/voice?format=mp3`));
      await expectRefusal(await call(worker, `/audio/${id}/voice`, { headers: { range: "bytes=0-9" } }));
    }
  });

  it("refuses a withheld stem, a missing stem, a bad kind and a bad format", async () => {
    const paths = [
      "/audio/cl-a-1/band", // withheld
      "/audio/cl-a-1/clean", // no such stem
      "/audio/cl-a-1/voice?format=flac",
      "/audio/cl-a-1/voice?format=MP3",
      "/audio/cl-a-1/voice?format=",
      "/audio/cl-a-1/drums",
      "/audio/cl-a-1/Voice",
      "/audio/cl-a-1/instrument-",
      "/audio/cl-a-1/instrument-Banjo",
      "/audio/cl-a-1",
      "/audio/cl-a-1/voice/extra",
      "/audio",
      "/audio/",
    ];
    for (const path of paths) await expectRefusal(await call(worker, path));
  });

  it("refuses when the stored size differs from the R2 object, and when the object is missing", async () => {
    await seedStem({ sideId: "cl-d-1", kind: "voice", format: "mp3", bytes, claimedBytes: SIZE - 1 });
    await seedStem({ sideId: "cl-d-1", kind: "band", format: "mp3", bytes, skipObject: true });
    await expectRefusal(await call(worker, "/audio/cl-d-1/voice"));
    await expectRefusal(await call(worker, "/audio/cl-d-1/band"));
    await expectRefusal(await call(worker, "/audio/cl-d-1/voice", { method: "HEAD" }), "HEAD");
  });

  it("refuses when R2 fails, for GET and HEAD", async () => {
    const broken = envWith({ AUDIO: brokenBucket });
    await expectRefusal(await call(worker, "/audio/cl-a-1/voice", undefined, broken));
    await expectRefusal(await call(worker, "/audio/cl-a-1/voice", { method: "HEAD" }, broken), "HEAD");
  });

  it("refuses when D1 fails, and when the clock gives nothing usable", async () => {
    await expectRefusal(await call(worker, "/audio/cl-a-1/voice", undefined, envWith({ DB: brokenDb })));
    await expectRefusal(await call(makeWorker({ now: () => Number.NaN }), "/audio/cl-a-1/voice"));
  });

  it("opens an arriving record's stem once its date arrives", async () => {
    const later = makeWorker({ now: () => Date.UTC(2027, 0, 1, 12) });
    expect((await call(later, "/audio/ar-c-1/voice")).status).toBe(200);
  });
});

describe("Audio_Route: methods", () => {
  it("answers 405 with Allow and no-store, whatever the side's state, without touching D1 or R2", async () => {
    const dead = envWith({ DB: brokenDb, AUDIO: brokenBucket });
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      for (const path of ["/audio/cl-a-1/voice", "/audio/hd-p-1/voice", "/audio/no-such-side/voice", "/audio/x"]) {
        for (const e of [env as Env, dead]) {
          const res = await call(worker, path, { method }, e);
          expect(res.status, `${method} ${path}`).toBe(405);
          expect(res.headers.get("allow")).toBe("GET, HEAD");
          expect(res.headers.get("cache-control")).toBe("no-store");
        }
      }
    }
  });

  it("sends no-store on a Refusal", async () => {
    expect((await call(worker, "/audio/hd-p-1/voice")).headers.get("cache-control")).toBe("no-store");
  });
});

describe("Provenance_Route", () => {
  const path = (id: string, query = "?us=confirmed") => `/api/records/${id}/provenance${query}`;

  it("returns the provenance file as text with the facts, the credits and the closing note", async () => {
    const res = await call(worker, path("cl-a-1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    for (const expected of [
      "Title: Alpha Blues",
      "Artist: Alpha Band",
      "Ann Player",
      "Label: Label",
      "Catalog number: Cat 1",
      "Issue year: 1925",
      "https://example.org/issue",
      ISSUE_NOTE,
      "A. Composer",
      "Recording rule: 1923-1946",
      "Song rule: song-term",
      "Date evaluated: 2026-11-20",
      "Transfer: UCSB Library, Discography of American Historical Recordings - https://adp.library.ucsb.edu/index.php/matrix/detail/1",
      "Credit: Credit line.",
      "Public domain in the United States as of 2026-11-20 under the rules above. Other countries may still protect the song. This is our reading of US law, not legal advice.",
    ]) {
      expect(text, expected).toContain(expected);
    }
    expect(text.trimEnd().endsWith("not legal advice.")).toBe(true);
    expect(text).not.toContain("Content note:");
    expect(text).not.toMatch(/<img|\.(png|jpe?g|gif|webp|svg)\b/i);
  });

  it("lists published stems with kind, format, model, version and settings, and leaves out withheld ones", async () => {
    const text = await (await call(worker, path("cl-a-1"))).text();
    expect(text).toContain('voice.mp3 | model: test-model | version: 1.0 | settings: {"steps":3}');
    expect(text).toContain("voice.wav");
    expect(text).not.toContain("band.mp3");
  });

  it("returns the same data as JSON when the request accepts application/json", async () => {
    const res = await call(worker, path("cl-a-1"), { headers: { accept: "application/json" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as Json;
    expect(body).toMatchObject({
      title: "Alpha Blues",
      artist: "Alpha Band",
      issueYear: 1925,
      dateEvaluated: "2026-11-20",
      artistCredit: "Credit line.",
      transferCredit: { text: "UCSB Library, Discography of American Historical Recordings", url: "https://adp.library.ucsb.edu/index.php/matrix/detail/1" },
      closingNote: "Public domain in the United States as of 2026-11-20 under the rules above. Other countries may still protect the song. This is our reading of US law, not legal advice.",
    });
    expect(body.stems.map((s: Json) => `${s.kind}.${s.format}`)).toEqual(["instrument-banjo.mp3", "voice.mp3", "voice.wav"]);
  });

  it("includes the content note for a mild record", async () => {
    const text = await (await call(worker, path("cl-b-1"))).text();
    expect(text).toContain(`Content note: ${MILD_NOTE}`);
  });

  it("answers 400 for a cleared record when the request lacks us=confirmed", async () => {
    for (const query of ["", "?us=", "?us=yes", "?us=Confirmed", "?us=confirmed2"]) {
      expect((await call(worker, path("cl-a-1", query))).status, query).toBe(400);
    }
  });

  it("answers hidden, withdrawn, locked and unknown ids with the Refusal, never a 400, whatever us says", async () => {
    for (const id of [...HIDDEN, "ar-c-1", "ar-e-1", "no-such-side", "Bad_Id!"]) {
      for (const query of ["", "?us=confirmed", "?us=no"]) {
        await expectRefusal(await call(worker, path(id, query)));
      }
    }
  });

  it("opens an arriving record's provenance once its date arrives, with that date in the closing note", async () => {
    const later = makeWorker({ now: () => Date.UTC(2027, 0, 1, 12) });
    const res = await call(later, path("ar-c-1"));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("as of 2027-01-01 under the rules above");
  });

  it("answers 405 for other methods, and the Refusal when D1 fails", async () => {
    const res = await call(worker, path("cl-a-1"), { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.get("cache-control")).toBe("no-store");
    await expectRefusal(await call(worker, path("cl-a-1"), undefined, envWith({ DB: brokenDb })));
  });
});
