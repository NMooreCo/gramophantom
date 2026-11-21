// Feature: rights-gate | Property P4 (R1.2)
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/rights/gate.js';
import type { CalendarDate, GateInput } from '../../src/rights/types.js';
import { arbDate, arbRecord, arbRecordAndDate } from './generators.js';

function dateToMs(d: CalendarDate): number {
  return Date.UTC(d.year, d.month - 1, d.day);
}

describe('P4 — Monotonicity', () => {
  it('for any arbRecord and two dates d1 ≤ d2: cleared on d1 implies cleared on d2', () => {
    let clearedD1Count = 0;

    fc.assert(
      fc.property(arbRecord, arbDate, arbDate, (input: GateInput, d1: CalendarDate, d2: CalendarDate) => {
        // Ensure d1 ≤ d2
        const [earlier, later] =
          dateToMs(d1) <= dateToMs(d2) ? [d1, d2] : [d2, d1];

        const r1 = evaluate(input, earlier);
        const r2 = evaluate(input, later);

        if (r1.status === 'cleared') {
          clearedD1Count++;
          expect(r2.status).toBe('cleared');
        }
      }),
      { numRuns: 300 },
    );

    expect(clearedD1Count).toBeGreaterThan(0);
  });

  it('using arbRecordAndDate (boundary-tied dates): cleared on boundary implies cleared one day later', () => {
    let clearedCount = 0;

    fc.assert(
      fc.property(arbRecordAndDate, ({ input, date }) => {
        const r1 = evaluate(input, date);
        // The day after should also be cleared if today is cleared
        const nextDay = new Date(Date.UTC(date.year, date.month - 1, date.day + 1));
        const datePlus1: CalendarDate = {
          year: nextDay.getUTCFullYear(),
          month: nextDay.getUTCMonth() + 1,
          day: nextDay.getUTCDate(),
        };
        const r2 = evaluate(input, datePlus1);

        if (r1.status === 'cleared') {
          clearedCount++;
          expect(r2.status).toBe('cleared');
        }
      }),
      { numRuns: 200 },
    );

    expect(clearedCount).toBeGreaterThan(0);
  });
});
