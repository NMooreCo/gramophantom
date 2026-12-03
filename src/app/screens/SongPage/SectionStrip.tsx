// The Song_Page's Section_Strip: the song's running order as a read-only dance card.
// Presentational: it takes the cells and the playing index, and has no controls.

import { sectionAnnouncement } from "./sectionStripText.js";
import type { SectionCell } from "./sectionStripText.js";

export interface SectionStripProps {
  readonly cells: readonly SectionCell[];
  /** 0-based index into `cells` of the Section that is playing, or null when stopped. */
  readonly playingIndex: number | null;
}

export function SectionStrip({ cells, playingIndex }: SectionStripProps) {
  if (cells.length === 0) {
    return <p className="sstrip-empty">This song has no sections yet.</p>;
  }
  // Announced once per Section (better-songs 13.6): the text depends only on playingIndex and the
  // cells, so a re-render with the same index leaves the region unchanged. The song player's own
  // `say` calls cover only "The Dance Card is empty", so a Section change is never announced twice.
  const announcement = sectionAnnouncement(cells, playingIndex);
  return (
    <>
    <p className="visually-hidden sstrip-live" aria-live="polite" aria-atomic="true">
      {announcement}
    </p>
    <ol className="sstrip" aria-label="Song sections">
      {cells.map((cell, i) => {
        const playing = playingIndex === i;
        const className = [
          "sstrip-cell",
          playing ? "sstrip-playing" : "",
          cell.missingScene ? "sstrip-missing" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <li key={i} className={className} aria-current={playing ? "true" : undefined}>
            <span className="sstrip-num">{cell.number}</span>
            <span className="sstrip-name">{cell.missingScene ? "empty scene" : cell.sceneName}</span>
            {!cell.missingScene && cell.sceneLetter !== undefined && cell.sceneLetter !== "" && cell.sceneLetter !== cell.sceneName ? (
              <span className="sstrip-letter">Scene {cell.sceneLetter}</span>
            ) : null}
            <span className="sstrip-bars">{cell.barsText}</span>
            {cell.missingScene ? null : (
              <span className="sstrip-spirits">
                {[...cell.spirits, ...(cell.hasDrums ? ["drums"] : [])].join(", ")}
              </span>
            )}
          </li>
        );
      })}
    </ol>
    </>
  );
}
