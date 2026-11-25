// Names for guest Bounce_Tracks (guest-spirits R13). Pure: no I/O, no clock, no DOM.
import { bankLetter } from "./padBank.js";

/** "bank B, guest Down Home Blues": the Track's name in the dialog and the INFO title. */
export function guestTrackName(bankIndex: number, guestTitle: string): string {
  return `bank ${bankLetter(bankIndex)}, guest ${guestTitle}`;
}
