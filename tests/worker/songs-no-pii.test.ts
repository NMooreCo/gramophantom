// song-sharing task 4.4: no IP address and no Project text in logs, responses or tables.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { serializeProject } from "../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../src/app/audio/projectSchema.js";
import { defaultPadSettings, setPad } from "../../src/app/audio/padBank.js";
import { initialProject } from "../../src/app/lib/projectState.js";
import { brokenDb, call, envWith, makeWorker } from "./harness.js";
import { seedShop } from "./shop.js";

const IP = "198.51.100.77";
const IPV6 = "2001:db8:abcd:12::77";
const TYPED = ["Zebra moonlight verse", "Quokka secret kit", "Walrus pad words", "Narwhal guest title", "Ibex guest artist"];

const lines: string[] = [];
const worker = makeWorker({ log: (line: string) => void lines.push(line) });

const headersFor = (ip: string): Record<string, string> => ({ "content-type": "application/json", "CF-Connecting-IP": ip });

/** A Project on a cleared record, carrying recognisable typed text in every Free_Text_Field. */
function typedProject(): ProjectFile {
  const p = initialProject("cl-a-1", 100);
  p.scenes[0] = { ...p.scenes[0]!, name: TYPED[0]! };
  const bank = p.banks[0]!;
  const pad = { slice: { lane: "voice", start: 1, end: 2, record: "cl-b-1" }, settings: defaultPadSettings(), label: TYPED[2]! };
  p.banks[0] = setPad({ ...bank, name: TYPED[1]! }, 0, pad);
  p.guests = [{ id: "cl-b-1", title: TYPED[3]!, artist: TYPED[4]!, stems: ["voice"] }];
  return p;
}

/** Every row of every user table, as one JSON string. */
async function dumpTables(): Promise<{ names: string[]; dump: string }> {
  const master = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'",
  ).all<{ name: string }>();
  const names = master.results.map((r) => r.name).sort();
  const all: Record<string, unknown[]> = {};
  for (const name of names) all[name] = (await env.DB.prepare(`SELECT * FROM "${name}"`).all()).results;
  return { names, dump: JSON.stringify(all) };
}

beforeEach(async () => {
  lines.length = 0;
  await resetStorage(env.DB, env.AUDIO);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM shared_songs"),
    env.DB.prepare("DELETE FROM song_rate_limits"),
    env.DB.prepare("DELETE FROM song_daily_counts"),
  ]);
  await seedShop();
});

describe("no IP address or Project text in logs, responses or tables", () => {
  it("keeps both out of every log line, response and table, and stores the Canonical_Text", async () => {
    const raw = serializeProject(typedProject());
    const seen: string[] = [];
    const record = async (res: Response): Promise<Response> => {
      seen.push(`${res.status}\n${[...res.headers.entries()].join("\n")}\n${await res.clone().text()}`);
      return res;
    };

    // Stored, repeated, wrong type, unreadable (carrying the typed words), over the cap, uncleared, D1 down, hourly limit.
    const created = await record(await call(worker, "/api/songs", { method: "POST", headers: headersFor(IP), body: raw }));
    expect(created.status).toBe(201);
    const { id } = (await created.clone().json()) as { id: string };
    await record(await call(worker, "/api/songs", { method: "POST", headers: headersFor(IPV6), body: raw }));
    await record(await call(worker, "/api/songs", { method: "POST", headers: { ...headersFor(IP), "content-type": "text/plain" }, body: raw }));
    await record(await call(worker, "/api/songs", { method: "POST", headers: headersFor(IP), body: `{${TYPED[0]}` }));
    await record(await call(worker, "/api/songs", { method: "POST", headers: headersFor(IP), body: "x".repeat(262145) }));
    const bad = typedProject();
    bad.recordId = "ar-c-1";
    await record(await call(worker, "/api/songs", { method: "POST", headers: headersFor(IP), body: serializeProject(bad) }));
    const odd = typedProject();
    odd.scenes[0] = { ...odd.scenes[0]!, lanes: { "Odd Lane Name!": { mute: false, solo: false, locked: false } } };
    await record(await call(worker, "/api/songs", { method: "POST", headers: headersFor(IP), body: serializeProject(odd) }));
    await record(await call(worker, "/api/songs", { method: "POST", headers: headersFor(IP), body: raw }, envWith({ DB: brokenDb })));
    await record(await call(worker, `/api/songs/${id}`, { headers: { "CF-Connecting-IP": IP } }));
    for (let i = 0; i < 20; i++) await call(worker, "/api/songs", { method: "POST", headers: headersFor(IP), body: raw });
    const limited = await record(await call(worker, "/api/songs", { method: "POST", headers: headersFor(IP), body: raw }));
    expect(limited.status).toBe(429);

    const { names, dump } = await dumpTables();
    expect(names).toEqual(expect.arrayContaining(["shared_songs", "song_rate_limits", "song_daily_counts", "song_rate_salt"]));

    const surfaces = { logs: lines.join("\n"), responses: seen.join("\n---\n"), tables: dump };
    for (const [where, text] of Object.entries(surfaces)) {
      for (const secret of [IP, IPV6, ...TYPED, "Odd Lane Name"]) {
        expect(text.includes(secret), `${where} holds "${secret}"`).toBe(false);
      }
    }
    // The IP's own hash is the only trace, and it is not the IP: no table value is the IP's octets.
    expect(lines.length).toBeGreaterThan(0);

    // shared_songs holds the Canonical_Text (defaults), not the raw body.
    const stored = await env.DB.prepare("SELECT project_text FROM shared_songs WHERE id = ?").bind(id).first<{ project_text: string }>();
    expect(stored?.project_text).toBeTruthy();
    expect(stored?.project_text).not.toBe(raw);
    expect(stored?.project_text).toContain('"name":"Bank A"');
    expect(stored?.project_text).toContain("Beta Stomp");
  });
});
