import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const dir = "src/app/screens/ShopFloor/";
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
/** Declarations that apply to `selector` outside any media query (media "") or inside the one named. */
function decls(css: string, selector: string, media: string): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (body: string) => {
    for (const d of body.split(";")) {
      const i = d.indexOf(":");
      if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim().replace(/\s+/g, " ");
    }
  };
  const scope = media === "" ? css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, "") : mediaBody(css, media);
  const re = new RegExp(`(?:^|[}])\\s*((?:[^{}]*,\\s*)?${selector.replace(".", "\\.")}(?:\\s*,[^{}]*)?)\\s*\\{([^{}]*)\\}`, "g");
  for (const m of scope.matchAll(re)) add(m[2] ?? "");
  return out;
}
function mediaBody(css: string, media: string): string {
  const start = css.indexOf(`@media (${media})`);
  if (start < 0) return "";
  const open = css.indexOf("{", start);
  let depth = 1;
  let i = open + 1;
  while (depth > 0 && i < css.length) depth += css[i] === "{" ? 1 : css[i] === "}" ? -1 : 0, i++;
  return css.slice(open + 1, i - 1);
}
describe("Listening_Room column and gutter", () => {
  const shop = strip(readFileSync(dir + "shop.css", "utf8"));
  const room = strip(readFileSync(dir + "listening-room.css", "utf8"));
  const inline = (d: Record<string, string>) => {
    // Resolve padding shorthand (top right bottom left) and the longhands to a left/right pair.
    const p = (d["padding"] ?? "").split(" ");
    const right = d["padding-right"] ?? (p.length >= 2 ? p[1] : p[0]);
    const left = d["padding-left"] ?? (p.length === 4 ? p[3] : p.length >= 2 ? p[1] : p[0]);
    return { left, right };
  };
  it("uses the crates' max-width and centring at desktop", () => {
    const c = decls(shop, ".crates", "");
    const r = decls(room, ".listening-room", "");
    expect(c["max-width"]).toBe("var(--page-w)");
    expect(r["max-width"]).toBe(c["max-width"]);
    expect(r["margin"]).toBe(c["margin"]);
    expect(inline(r)).toEqual(inline(c));
  });
  // Rules that apply at a width: the base rule, then every narrower query down to the one named.
  const at = (css: string, selector: string, medias: string[]) =>
    inline(Object.assign({}, decls(css, selector, ""), ...medias.map((m) => decls(css, selector, m))));
  const TABLET = "max-width: 1023px";
  const PHONE = "max-width: 640px";
  for (const medias of [[TABLET], [TABLET, PHONE]]) {
    it(`uses the crates' side gutter at ${medias.at(-1)}`, () => {
      const r = at(room, ".listening-room", medias);
      expect(r).toEqual(at(shop, ".crates", medias));
      expect(r.left).toMatch(/^var\(--space-\d\)$/);
    });
  }

  describe("song grid", () => {
    const cols = (media: string) => decls(room, ".listening-list", media)["grid-template-columns"];
    it("splits evenly: 3 columns, then 2, then 1", () => {
      expect(cols("")).toBe("repeat(3, minmax(0, 1fr))");
      expect(cols(TABLET)).toBe("repeat(2, minmax(0, 1fr))");
      expect(cols(PHONE)).toBe("minmax(0, 1fr)");
    });
    it("never auto-fills or auto-fits", () => {
      expect(room).not.toMatch(/auto-(fill|fit)/);
    });
    it("changes columns at the same widths the gutter changes", () => {
      const queries = (css: string) => [...css.matchAll(/@media \((max-width: \d+px)\)/g)].map((m) => m[1] ?? "");
      for (const q of [TABLET, PHONE]) {
        expect(queries(shop)).toContain(q);
        expect(decls(room, ".listening-room", q)).not.toEqual({});
        expect(decls(room, ".listening-list", q)["grid-template-columns"]).toBeDefined();
      }
      expect(queries(room)).toEqual([TABLET, PHONE]);
    });
  });
});
