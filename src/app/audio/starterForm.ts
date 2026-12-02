/**
 * Requirement 7: Section Bar counts from each Role's Passage_Length.
 * Pure: no AudioContext, no DOM, no I/O.
 *
 * Every Section plays its Passage once, so its Bars equal the Passage_Length (a whole multiple, at
 * most twice the length). Intro, Verse, Chorus, Break, Verse, Chorus. A blues record whose Verse and
 * Chorus Passages are both 12 Bars gets 12-Bar Sections; a blues record that is not cut on 12-Bar
 * boundaries uses the default form.
 */
import { MAX_SECTIONS, MAX_TOTAL_BARS } from "./songTimeline";

// Same union as starterRoles.ts; defined here so this module has no import cycle.
export type Role = "intro" | "verse" | "chorus" | "break";

export type PassageLength = 4 | 8 | 12;

export interface FormPlan {
  /** [role, bars] per Section. */
  sections: readonly (readonly [role: Role, bars: number])[];
}

/** Each Section is the Passage played once; repeat count 2 is the most a Passage may play. */
const MAX_REPEATS = 2;

const FORM_ORDER: readonly Role[] = ["intro", "verse", "chorus", "break", "verse", "chorus"];

function defaultBars(length: number): number {
  return length;
}

function bluesBars(passageLengths: Readonly<Record<Role, PassageLength>>): number | null {
  return passageLengths.verse === 12 && passageLengths.chorus === 12 ? 12 : null;
}

export function planForm(passageLengths: Readonly<Record<Role, PassageLength>>, blues: boolean): FormPlan {
  const bluesLength = blues ? bluesBars(passageLengths) : null;
  const sections: [Role, number][] = [];
  let total = 0;
  for (const role of FORM_ORDER) {
    const length = passageLengths[role];
    let bars = bluesLength !== null && (role === "verse" || role === "chorus") ? bluesLength : defaultBars(length);
    bars = Math.min(bars, length * MAX_REPEATS);
    if (sections.length >= MAX_SECTIONS || total + bars > MAX_TOTAL_BARS) break;
    sections.push([role, bars]);
    total += bars;
  }
  return { sections };
}
