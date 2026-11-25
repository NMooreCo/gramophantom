import { describe, expect, it } from "vitest";
import { downloadJson } from "../../../src/app/lib/downloadJson.js";
import type { DownloadAnchor } from "../../../src/app/lib/downloadJson.js";

describe("downloadJson", () => {
  it("clicks an anchor with the file name, then revokes the URL", async () => {
    const calls: string[] = [];
    let blob: Blob | null = null;
    const anchor: DownloadAnchor = { href: "", download: "", click: () => calls.push(`click ${anchor.href} ${anchor.download}`) };
    downloadJson("patches.json", { a: 1 }, {
      doc: { createElement: () => anchor },
      url: {
        createObjectURL: (b) => {
          blob = b;
          calls.push("create");
          return "blob:x";
        },
        revokeObjectURL: (u) => calls.push(`revoke ${u}`),
      },
    });
    expect(calls).toEqual(["create", "click blob:x patches.json", "revoke blob:x"]);
    expect(blob).not.toBeNull();
    expect(JSON.parse(await (blob as unknown as Blob).text())).toEqual({ a: 1 });
  });

  it("revokes the URL even when the click throws", () => {
    let revoked = false;
    expect(() =>
      downloadJson("x.json", {}, {
        doc: { createElement: () => ({ href: "", download: "", click: () => { throw new Error("no"); } }) },
        url: { createObjectURL: () => "blob:y", revokeObjectURL: () => { revoked = true; } },
      }),
    ).toThrow("no");
    expect(revoked).toBe(true);
  });
});
