// song-sharing R6.1-R6.5: migration 0002 adds the shared-song tables and leaves the catalog alone.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const NEW_TABLES = ["shared_songs", "song_rate_limits", "song_daily_counts", "song_rate_salt"];
const CATALOG_TABLES = ["discs", "sides"];
const GOOD_ID = "Abc123_-Abc123_-";

async function tableNames(): Promise<string[]> {
  const r = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>();
  return r.results.map((x) => x.name);
}

async function insertSong(id: string, text: string): Promise<void> {
  await env.DB.prepare("INSERT INTO shared_songs (id, project_text, stored_at) VALUES (?, ?, ?)").bind(id, text, 1).run();
}

describe("migration 0002 (shared songs)", () => {
  it("creates the four new tables", async () => {
    const names = await tableNames();
    for (const t of NEW_TABLES) expect(names).toContain(t);
  });

  it("keeps the catalog tables and their columns", async () => {
    const names = await tableNames();
    for (const t of CATALOG_TABLES) expect(names).toContain(t);
    const cols = await env.DB.prepare("PRAGMA table_info(discs)").all<{ name: string }>();
    expect(cols.results.map((c) => c.name)).toContain("issue_evidence_json");
  });

  it("accepts a well-formed song and refuses a duplicate id", async () => {
    await insertSong(GOOD_ID, "{}");
    await expect(insertSong(GOOD_ID, "{}")).rejects.toThrow();
    await env.DB.prepare("DELETE FROM shared_songs WHERE id = ?").bind(GOOD_ID).run();
  });

  it.each([
    ["too short", "Abc123_-Abc123_"],
    ["too long", "Abc123_-Abc123_-A"],
    ["a space", "Abc123_-Abc123_ "],
    ["a plus sign", "Abc123_-Abc123_+"],
    ["a slash", "Abc123_-Abc123_/"],
  ])("rejects an id that is %s", async (_label, id) => {
    await expect(insertSong(id, "{}")).rejects.toThrow();
  });

  it("limits the text to 262144 bytes, counting bytes not characters", async () => {
    await insertSong("Limit0000000000a", "a".repeat(262144));
    await expect(insertSong("Limit0000000000b", "a".repeat(262145))).rejects.toThrow();
    // 131073 two-byte characters: under the limit in characters, over it in bytes.
    await expect(insertSong("Limit0000000000c", "é".repeat(131073))).rejects.toThrow();
    await env.DB.prepare("DELETE FROM shared_songs").run();
  });

  it("allows only one salt row, with id 1", async () => {
    await env.DB.prepare("INSERT INTO song_rate_salt (id, salt) VALUES (1, 's')").run();
    await expect(env.DB.prepare("INSERT INTO song_rate_salt (id, salt) VALUES (2, 's')").run()).rejects.toThrow();
    await env.DB.prepare("DELETE FROM song_rate_salt").run();
  });
});
