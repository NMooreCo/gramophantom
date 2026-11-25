// Writing a chopped guest stretch to pads (guest-spirits R4). Pure: no I/O, no clock, no DOM.
import { MAX_PAD_LABEL, PADS_PER_BANK, setPadSlice } from "./padBank.js";
import type { PadBank, PadSlice } from "./padBank.js";

/** "voice 3": the Guest_Spirit's name and the slice number, 1 to 24 characters, never a performer's name. */
export function guestPadLabel(spiritName: string, sliceNumber: number): string {
  const text = `${spiritName} ${sliceNumber}`.trim();
  return (text.length > MAX_PAD_LABEL ? text.slice(0, MAX_PAD_LABEL).trim() : text) || String(sliceNumber);
}

export function emptyPadCount(bank: PadBank, from = 0): number {
  let n = 0;
  for (let i = Math.max(0, from); i < PADS_PER_BANK; i++) if ((bank.pads[i] ?? null) === null) n++;
  return n;
}

export interface GuestFill {
  bank: PadBank;
  written: number;
  leftOut: number;
}

/**
 * Writes the slices, in order, to the empty Pads at or after `first`, skipping filled ones, which stay
 * unchanged (R4.4). Slices that find no empty Pad are counted as left out (R4.7).
 */
export function fillEmptyFrom(
  bank: PadBank,
  first: number,
  slices: readonly { start: number; end: number }[],
  guest: { record: string; kind: string; spiritName: string },
): GuestFill {
  let b = bank;
  let written = 0;
  let at = Math.max(0, Math.floor(first));
  for (const s of slices) {
    while (at < PADS_PER_BANK && (b.pads[at] ?? null) !== null) at++;
    if (at >= PADS_PER_BANK) break;
    const slice: PadSlice = { lane: guest.kind, start: s.start, end: s.end, record: guest.record };
    b = setPadSlice(b, at, slice, guestPadLabel(guest.spiritName, written + 1));
    written++;
    at++;
  }
  return { bank: b, written, leftOut: slices.length - written };
}
