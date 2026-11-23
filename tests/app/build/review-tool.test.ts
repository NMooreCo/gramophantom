// The ear-review tool (scripts/review.ts): loopback only, one file written, atomically.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REVIEW_HOST, startReviewServer } from "../../../scripts/review";
import type { ReviewConfig } from "../../../scripts/review";
import { REVIEW_MARKER, REVIEW_MARKERS, findLeaks } from "../../../scripts/check-bundle";

let dir: string;
let cfg: ReviewConfig;
let server: Server;
let port: number;

function stemState(status: string, reasons: string[] = []): unknown {
  return { status, reasons, quality: { scored: true, leakDb: 41.5, leakThreshold: 40 }, settings: { masterGainDb: -2.5, wavPeakDbfs: -1.05, mp3PeakDbfs: -1.2 }, files: {} };
}

function writeSide(id: string, withRestored: boolean): void {
  const work = join(dir, "pipeline", "work", id);
  mkdirSync(join(work, "versions", "restored"), { recursive: true });
  writeFileSync(join(work, "state.json"), JSON.stringify({ stems: { voice: stemState("published"), band: stemState("withheld", ["leak-below-threshold"]) } }));
  for (const kind of ["voice", "band"]) {
    writeFileSync(join(work, `${kind}.wav`), "wav");
    writeFileSync(join(work, `${kind}.mp3`), "0123456789");
  }
  writeFileSync(join(work, "reference.mp3"), "0123456789");
  if (withRestored) {
    writeFileSync(join(work, "versions.json"), JSON.stringify({ format: "gramophantom-versions/1", stems: { voice: { restored: {} } } }));
    writeFileSync(join(work, "versions", "restored", "voice.mp3"), "abcdefghij");
  }
}

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any; text: string; headers: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = request({ host: REVIEW_HOST, port, path, method, headers: { ...(payload ? { "content-type": "application/json" } : {}), ...headers } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => {
        let json: unknown = null;
        try {
          json = JSON.parse(text);
        } catch {
          /* not JSON */
        }
        resolve({ status: res.statusCode ?? 0, json, text, headers: res.headers });
      });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const decisionsFile = (): string => join(dir, "pipeline", "review", "decisions.json");

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "review-"));
  mkdirSync(join(dir, "pipeline", "review"), { recursive: true });
  mkdirSync(join(dir, "data"), { recursive: true });
  writeSide("side-a", true);
  writeSide("side-b", false);
  writeSide("side-serious", false);
  writeFileSync(join(dir, "page.html"), "<html>page</html>");
  writeFileSync(
    join(dir, "data", "catalog.json"),
    JSON.stringify({ discs: [{ sides: [{ id: "side-a", title: "Alpha", performers: "P", content: { rating: "none" } }, { id: "side-serious", title: "Hidden", content: { rating: "serious" } }] }] }),
  );
  cfg = { pipelineRoot: join(dir, "pipeline"), catalogPath: join(dir, "data", "catalog.json"), pagePath: join(dir, "page.html") };
  const started = await startReviewServer(cfg, 0);
  server = started.server;
  port = started.port;
});

afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the review server", () => {
  it("listens on 127.0.0.1 only", () => {
    const a = server.address();
    expect(a !== null && typeof a === "object" ? a.address : "").toBe("127.0.0.1");
  });

  it("answers only requests that name its own address", async () => {
    expect((await call("GET", "/api/sides")).status).toBe(200);
    expect((await call("GET", "/api/sides", undefined, { host: `evil.example:${port}` })).status).toBe(403);
    expect((await call("GET", "/api/sides", undefined, { host: "127.0.0.1:1" })).status).toBe(403);
  });

  it("serves the page and lists the sides, hiding a serious one", async () => {
    expect((await call("GET", "/")).text).toContain("page");
    const { json } = await call("GET", "/api/sides");
    expect(json.sides.map((s: { id: string }) => s.id)).toEqual(["side-a", "side-b"]);
    const a = json.sides[0];
    expect(a.title).toBe("Alpha");
    expect(a.hasReference).toBe(true);
    const voice = a.stems.find((s: { kind: string }) => s.kind === "voice");
    const band = a.stems.find((s: { kind: string }) => s.kind === "band");
    expect(voice.versions).toEqual(["raw", "restored"]);
    expect(band.versions).toEqual(["raw"]);
    expect(band.status).toBe("withheld");
    expect(band.reasons).toEqual(["leak-below-threshold"]);
    expect(voice.gainDb).toBe(-2.5);
    expect(voice.decision).toBeNull();
  });

  it("streams a stem with range support", async () => {
    const whole = await call("GET", "/audio/side-a/voice.raw.mp3");
    expect(whole.status).toBe(200);
    expect(whole.text).toBe("0123456789");
    const part = await call("GET", "/audio/side-a/voice.raw.mp3", undefined, { range: "bytes=2-4" });
    expect(part.status).toBe(206);
    expect(part.text).toBe("234");
    expect(part.headers["content-range"]).toBe("bytes 2-4/10");
    expect((await call("GET", "/audio/side-a/voice.restored.mp3")).text).toBe("abcdefghij");
    expect((await call("GET", "/audio/side-a/reference.raw.mp3")).status).toBe(200);
    expect((await call("GET", "/audio/side-a/..%2F..%2Fstate.raw.mp3")).status).toBe(404);
    expect((await call("GET", "/audio/side-b/voice.restored.mp3")).status).toBe(404);
  });

  it("writes a decision atomically with side, stem, decision, version, note and time", async () => {
    const r = await call("POST", "/api/decision", { side: "side-a", stem: "voice", decision: "approve", version: "restored", note: "warm" });
    expect(r.status).toBe(200);
    const doc = JSON.parse(readFileSync(decisionsFile(), "utf8"));
    expect(doc.format).toBe("gramophantom-decisions/1");
    expect(doc.decisions).toHaveLength(1);
    expect(doc.decisions[0]).toMatchObject({ side: "side-a", stem: "voice", decision: "approve", version: "restored", note: "warm" });
    expect(doc.decisions[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(readdirSync(join(dir, "pipeline", "review")).filter((n) => n.includes(".tmp-"))).toEqual([]);
    expect((await call("GET", "/api/sides")).json.sides[0].stems[0].decision.version).toBe("restored");
  });

  it("replaces a decision for the same stem, keeps the others, and clears one", async () => {
    await call("POST", "/api/decision", { side: "side-a", stem: "band", decision: "approve", version: "raw" }); // the owner's override
    await call("POST", "/api/decision", { side: "side-a", stem: "voice", decision: "reject", version: "raw", note: "thin" });
    let doc = JSON.parse(readFileSync(decisionsFile(), "utf8"));
    expect(doc.decisions.map((d: { stem: string; decision: string }) => `${d.stem}:${d.decision}`)).toEqual(["band:approve", "voice:reject"]);
    await call("POST", "/api/decision", { side: "side-a", stem: "band", decision: "clear" });
    doc = JSON.parse(readFileSync(decisionsFile(), "utf8"));
    expect(doc.decisions.map((d: { stem: string }) => d.stem)).toEqual(["voice"]);
  });

  it("two quick decisions both land", async () => {
    await Promise.all([
      call("POST", "/api/decision", { side: "side-b", stem: "voice", decision: "approve" }),
      call("POST", "/api/decision", { side: "side-b", stem: "band", decision: "reject" }),
    ]);
    const stems = JSON.parse(readFileSync(decisionsFile(), "utf8")).decisions.filter((d: { side: string }) => d.side === "side-b").map((d: { stem: string }) => d.stem);
    expect(stems).toEqual(["band", "voice"]);
  });

  it("refuses bad requests and writes nothing for them", async () => {
    const before = readFileSync(decisionsFile(), "utf8");
    expect((await call("POST", "/api/decision", { side: "side-a", stem: "instrument-tuba", decision: "approve" })).status).toBe(404);
    expect((await call("POST", "/api/decision", { side: "side-a", stem: "band", decision: "approve", version: "restored" })).status).toBe(409);
    expect((await call("POST", "/api/decision", { side: "side-a", stem: "voice", decision: "maybe" })).status).toBe(400);
    expect((await call("POST", "/api/decision", { side: "../x", stem: "voice", decision: "approve" })).status).toBe(400);
    expect((await call("POST", "/api/decision", { side: "side-a", stem: "voice", decision: "approve", note: "x".repeat(3000) })).status).toBe(400);
    expect((await call("POST", "/api/decision", { side: "side-a", stem: "voice", decision: "approve" }, { origin: "http://evil.example" })).status).toBe(403);
    expect((await call("POST", "/api/decision", { side: "side-serious", stem: "voice", decision: "approve" })).status).toBe(404);
    expect(readFileSync(decisionsFile(), "utf8")).toBe(before);
  });

  it("never overwrites a damaged decisions file", async () => {
    writeFileSync(decisionsFile(), "{broken");
    const r = await call("POST", "/api/decision", { side: "side-a", stem: "voice", decision: "approve" });
    expect(r.status).toBe(409);
    expect(readFileSync(decisionsFile(), "utf8")).toBe("{broken");
    expect((await call("GET", "/api/sides")).json.decisionsOk).toBe(false);
  });
});

describe("keeping the tool out of the build", () => {
  it("is found by the bundle check's markers", () => {
    const source = readFileSync(join(__dirname, "..", "..", "..", "scripts", "review.ts"), "utf8");
    expect(source).toContain(REVIEW_MARKER);
    expect(findLeaks({ "assets/x.js": `a;${REVIEW_MARKER};b` }, REVIEW_MARKERS)).toEqual([{ file: "assets/x.js", marker: REVIEW_MARKER }]);
    expect(findLeaks({ "assets/x.js": "gramophantom-decisions/1" }, REVIEW_MARKERS)).toHaveLength(1);
    expect(findLeaks({ "assets/x.js": "var ok=1" }, REVIEW_MARKERS)).toEqual([]);
  });
});
