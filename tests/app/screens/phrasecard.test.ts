import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhraseCard } from "../../../src/app/screens/SeanceTable/PhraseCard.js";
import type { PhraseTrack } from "../../../src/app/screens/SeanceTable/PhraseCard.js";

const render = (tracks: PhraseTrack[]) =>
  renderToStaticMarkup(createElement(PhraseCard, { tracks, onSlice: () => {} }));

describe("the phrase card empty states", () => {
  it("tells the user to choose a track when tracks exist but no buffer has loaded", () => {
    const html = render([{ kind: "voice", label: "Voice", buffer: null }]);
    expect(html).toContain("Choose a track, then drag across its waveform to pick a phrase.");
    expect(html).toContain('aria-label="Phrase"');
    expect(html).not.toContain("Summon a record first");
  });

  it("says there is nothing to chop when the record has no tracks", () => {
    const html = render([]);
    expect(html).toContain("No tracks to chop yet.");
    expect(html).not.toContain("Summon a record first");
  });
});
