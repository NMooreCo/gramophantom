import { describe, expect, it } from "vitest";
import {
  eagerChunks,
  entriesFromHtml,
  findLeaks,
  FORBIDDEN_MARKERS,
  staticImports,
  TONE_MARKERS,
} from "../../../scripts/check-bundle";

describe("findLeaks", () => {
  it("reports a planted marker with its file name and marker", () => {
    const files = { "assets/a.js": "var x=1;", "assets/b.js": "var y='__GRAMOPHANTOM_SPIKE__';" };
    expect(findLeaks(files, FORBIDDEN_MARKERS)).toEqual([{ file: "assets/b.js", marker: "__GRAMOPHANTOM_SPIKE__" }]);
  });

  it("reports nothing for a clean set", () => {
    expect(findLeaks({ "a.js": "console.log(1)", "b.js": "" }, FORBIDDEN_MARKERS)).toEqual([]);
  });

  it.each(FORBIDDEN_MARKERS.map((m) => [m]))("detects %s", (marker) => {
    expect(findLeaks({ "x.js": `a;${marker};b` }, FORBIDDEN_MARKERS)).toEqual([{ file: "x.js", marker }]);
  });
});

describe("entry chunk scan", () => {
  const files = {
    "assets/index-1.js": 'import"./shared-2.js";import("./lazy-3.js");',
    "assets/shared-2.js": "// Tonejs/Tone.js bundled here",
    "assets/lazy-3.js": "ToneAudioNode",
  };

  it("staticImports ignores dynamic imports", () => {
    expect(staticImports("assets/index-1.js", files["assets/index-1.js"])).toEqual(["assets/shared-2.js"]);
  });

  it("reports Tone text in a statically imported chunk of the entry", () => {
    const eager = eagerChunks("assets/index-1.js", files);
    expect(eager).toContain("assets/shared-2.js");
    expect(eager).not.toContain("assets/lazy-3.js");
    const eagerFiles = Object.fromEntries(eager.map((n) => [n, files[n as keyof typeof files] ?? ""]));
    expect(findLeaks(eagerFiles, TONE_MARKERS)).toEqual([{ file: "assets/shared-2.js", marker: "Tonejs/Tone.js" }]);
  });

  it("reports nothing when Tone sits only in a lazy chunk", () => {
    const clean = { ...files, "assets/shared-2.js": "var a=1" };
    const eager = eagerChunks("assets/index-1.js", clean);
    const eagerFiles = Object.fromEntries(eager.map((n) => [n, clean[n as keyof typeof clean] ?? ""]));
    expect(findLeaks(eagerFiles, TONE_MARKERS)).toEqual([]);
  });
});

describe("entriesFromHtml", () => {
  it("returns the module script and modulepreload links, ignoring css", () => {
    const html =
      '<script type="module" crossorigin src="/assets/index-1.js"></script>' +
      '<link rel="modulepreload" href="/assets/vendor-2.js">' +
      '<link rel="stylesheet" href="/assets/index-3.css">';
    expect(entriesFromHtml(html)).toEqual(["assets/index-1.js", "assets/vendor-2.js"]);
  });
});
