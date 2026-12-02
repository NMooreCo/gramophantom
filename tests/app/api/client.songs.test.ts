import { describe, expect, it } from "vitest";
import { ApiError, createApi } from "../../../src/app/api/client.js";
import type { Fetcher } from "../../../src/app/api/client.js";

interface Call {
  path: string;
  init: RequestInit | undefined;
}

function fake(make: () => Response): { fetcher: Fetcher; calls: Call[] } {
  const calls: Call[] = [];
  const fetcher: Fetcher = async (path, init) => {
    calls.push({ path, init });
    return make();
  };
  return { fetcher, calls };
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("api.shareSong", () => {
  it("POSTs the text only, as application/json, to /api/songs", async () => {
    const { fetcher, calls } = fake(() => json({ id: "abc_DEF-123456789012345" }, 201));
    const text = '{"v":1}';
    const result = await createApi(fetcher).shareSong(text);
    expect(result).toEqual({ id: "abc_DEF-123456789012345" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.path).toBe("/api/songs");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.body).toBe(text);
    expect(new Headers(calls[0]?.init?.headers).get("content-type")).toBe("application/json");
  });

  it("carries status 429 on the ApiError", async () => {
    const { fetcher } = fake(() => json({ error: "slow down" }, 429));
    const err = await createApi(fetcher).shareSong("{}").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ kind: "status", status: 429 });
  });

  it("rejects a reply with no id", async () => {
    const { fetcher } = fake(() => json({}));
    await expect(createApi(fetcher).shareSong("{}")).rejects.toMatchObject({ kind: "shape" });
  });
});

describe("api.sharedSong", () => {
  it("GETs /api/songs/<id> and returns the id and project", async () => {
    const { fetcher, calls } = fake(() => json({ id: "a-b_1", project: { v: 1 } }));
    const result = await createApi(fetcher).sharedSong("a-b_1");
    expect(calls[0]?.path).toBe("/api/songs/a-b_1");
    expect(calls[0]?.init?.method).toBeUndefined();
    expect(result).toEqual({ id: "a-b_1", project: { v: 1 } });
  });

  it("reports a 404 with its status", async () => {
    const { fetcher } = fake(() => json({}, 404));
    await expect(createApi(fetcher).sharedSong("x")).rejects.toMatchObject({ kind: "status", status: 404 });
  });
});
