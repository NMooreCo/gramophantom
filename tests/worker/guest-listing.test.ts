// guest-spirits R2, R15.8: the listings the Guest_Picker reads never offer a sealed, withheld or hidden record.
// The shop fixture holds cleared records, arriving (sealed) ones, and hidden ones (pending, serious, withdrawn, locked).
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { resetStorage } from "../catalog/helpers.js";
import { parseListItem } from "../../src/app/api/client.js";
import { filterListings } from "../../src/app/screens/SeanceTable/guestPicker/guestFilter.js";
import { call, expectRefusal, makeWorker } from "./harness.js";
import { CLEARED, HIDDEN, seedShop } from "./shop.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const worker = makeWorker();

beforeEach(async () => {
  await resetStorage(env.DB, env.AUDIO);
  await seedShop();
});

async function pickerListings() {
  const crates = ((await (await call(worker, "/api/crates")).json()) as Json).crates as { crate: string; name: string }[];
  const out = [];
  for (const c of crates) {
    const body = (await (await call(worker, `/api/crates/${c.crate}`)).json()) as Json;
    out.push({ crate: c.crate as string, name: c.name, records: (body.records as unknown[]).map(parseListItem) });
  }
  return out;
}

describe("the listings the Guest_Picker reads", () => {
  it("offer exactly the cleared records: no sealed 1926 record, no withheld, hidden, pending or serious one", async () => {
    const listings = await pickerListings();
    const offered = filterListings(listings, "some-other-host", "").flatMap((g) => g.records.map((r) => r.id));
    expect([...offered].sort()).toEqual([...CLEARED].sort());
    for (const id of HIDDEN) expect(offered).not.toContain(id);
    expect(offered).not.toContain("ar-c-1"); // sealed: free on 2027-01-01
    expect(offered).not.toContain("ar-e-1");
  });

  it("lists the sealed records as arriving, so the picker can tell them apart", async () => {
    const listings = await pickerListings();
    const sealed = listings.flatMap((c) => c.records).filter((r) => r.status === "arriving").map((r) => r.id);
    expect(sealed.sort()).toEqual(["ar-c-1", "ar-e-1"]);
  });

  it("answers a hidden record and a record that does not exist with the same refusal", async () => {
    for (const id of [...HIDDEN, "no-such-record"]) {
      await expectRefusal(await call(worker, `/api/records/${id}`));
    }
  });
});
