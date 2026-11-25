// Pure: the Pad_Step_Row (16 cells, each empty or holding one Pad_Ref) and the Take log.

import { quantiseToStep, STEPS_PER_LOOP } from "./quantise";
import type { FilledPad, PadBank } from "./padBank";

/** A Pad of a Pad_Bank: the bank's stable id and the Pad index 0..15 (the-program R5.1). */
export interface PadRef {
  readonly bank: string;
  readonly pad: number;
}

export type PadStepRow = ReadonlyArray<PadRef | null>;

export function samePadRef(a: PadRef | null, b: PadRef | null): boolean {
  if (a === null || b === null) return a === b;
  return a.bank === b.bank && a.pad === b.pad;
}

/** The filled Pad a cell points at, or null (empty cell, missing bank or empty Pad). */
export function resolvePadRef(banks: readonly PadBank[], ref: PadRef | null): FilledPad | null {
  if (ref === null) return null;
  const bank = banks.find((b) => b.id === ref.bank);
  return bank?.pads[ref.pad] ?? null;
}

/** The row with every cell of a muted bank emptied. */
export function maskPadRow(row: PadStepRow, mutedBanks: ReadonlySet<string>): PadStepRow {
  if (mutedBanks.size === 0) return row;
  return row.map((c) => (c !== null && mutedBanks.has(c.bank) ? null : c));
}

/** One recording pass: the row before it and the row after it. */
export interface Take {
  readonly before: PadStepRow;
  readonly after: PadStepRow;
}

export const MAX_TAKES = 20;

export function emptyPadStepRow(): PadStepRow {
  return Array.from({ length: STEPS_PER_LOOP }, () => null);
}

function validStep(step: number): boolean {
  return Number.isInteger(step) && step >= 0 && step < STEPS_PER_LOOP;
}

/** Puts a Pad on a Step, replacing any Pad there. An invalid Step returns the row unchanged. */
export function setStep(row: PadStepRow, step: number, pad: PadRef): PadStepRow {
  if (!validStep(step)) return row;
  const ref: PadRef = { bank: pad.bank, pad: pad.pad };
  return row.map((cell, i) => (i === step ? ref : cell));
}

/** Empties a Step. An invalid Step returns the row unchanged. */
export function clearStep(row: PadStepRow, step: number): PadStepRow {
  if (!validStep(step)) return row;
  return row.map((cell, i) => (i === step ? null : cell));
}

/**
 * The Step a hit at `stepFloat` writes to. A hit in the last half Step of the
 * loop (15.5 up to 16, taken modulo 16) goes to Step 0 of the next pass.
 */
export function wrapStep(stepFloat: number): number {
  if (!Number.isFinite(stepFloat)) return 0;
  const m = ((stepFloat % STEPS_PER_LOOP) + STEPS_PER_LOOP) % STEPS_PER_LOOP;
  if (m >= STEPS_PER_LOOP - 0.5) return 0;
  return quantiseToStep(m);
}

/** Adds a closed Take, keeping the newest 20. */
export function pushTake(log: readonly Take[], take: Take): readonly Take[] {
  const next = [...log, take];
  return next.length > MAX_TAKES ? next.slice(next.length - MAX_TAKES) : next;
}

/** Removes the latest Take and returns the row as it was before it. An empty log gives `restored: null`. */
export function undoTake(log: readonly Take[]): { log: readonly Take[]; restored: PadStepRow | null } {
  if (log.length === 0) return { log, restored: null };
  const last = log[log.length - 1] as Take;
  return { log: log.slice(0, -1), restored: last.before };
}
