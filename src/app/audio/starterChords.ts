// The starter's Chord_Plan (first-visit R2). Pure: no I/O, no DOM, no clock, no random call.
import type { Chord } from "./chords.js";
import { FORMS } from "./forms.js";
import type { Song } from "./songTimeline.js";

export type StarterForm = "blues" | "aaba" | "verse-chorus";

/** R2.1: the progression family for a record's crate key. Anything else, or no crate, is verse-chorus. */
export function starterFormOf(recordStyle: string | undefined | null): StarterForm {
  if (recordStyle === "blues") return "blues";
  if (recordStyle === "dance-band" || recordStyle === "stage-and-parlor") return "aaba";
  return "verse-chorus";
}

/**
 * The starter's Sections as [sceneIndex, bars]. A blues Pair (Verse then Chorus) covers one whole
 * 12-bar cycle; the other forms keep Verse 4 + Chorus 4, which is one 8-bar phrase for AABA.
 */
export function starterSections(form: StarterForm): readonly (readonly [number, number])[] {
  const chorus = form === "blues" ? 8 : 4;
  return [
    [0, 2],
    [1, 4],
    [2, chorus],
    [3, 2],
    [1, 4],
    [2, chorus],
  ];
}

type Role = "rest" | "verse" | "chorus";

/** The starter's Scenes: 0 Intro and 3 Break stay on the tonic, 1 is the Verse, 2 the Chorus. */
function roleOf(sceneIndex: number): Role {
  if (sceneIndex === 1) return "verse";
  if (sceneIndex === 2) return "chorus";
  return "rest";
}

function take(source: readonly Chord[], n: number, from = 0): Chord[] {
  return Array.from({ length: n }, (_, i) => source[(from + i) % source.length] as Chord);
}

/** One Chord list per Section, one Chord per Bar. A function of the Song's shape and the form only (R2.8, R2.9). */
export function starterChords(song: Song, form: StarterForm): readonly (readonly Chord[])[] {
  if (form === "verse-chorus") {
    const verse = FORMS["verse-chorus"][0]?.chords ?? ["1"];
    const chorus = FORMS["verse-chorus"][1]?.chords ?? ["1"];
    return song.map((s) => {
      const role = roleOf(s.sceneIndex);
      return take(role === "verse" ? verse : role === "chorus" ? chorus : ["1"], s.bars);
    });
  }
  const run: readonly Chord[] =
    form === "blues" ? (FORMS["twelve-bar-blues"][0]?.chords ?? ["1"]) : (FORMS["aaba-32"][0]?.chords ?? ["1"]);
  let cursor = 0; // bars into the current Pair; every Verse starts a new Pair at bar 1 of the run
  return song.map((s) => {
    const role = roleOf(s.sceneIndex);
    if (role === "rest") return take(["1"], s.bars);
    if (role === "verse") cursor = 0;
    const list = take(run, s.bars, cursor);
    cursor += s.bars;
    return list;
  });
}
