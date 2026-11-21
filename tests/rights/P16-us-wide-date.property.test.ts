// Feature: rights-gate | Property P16 (R1.5)
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { usWideDate } from '../../src/rights/date.js';
import { arbUTCTimestamp } from './generators.js';

describe('P16 — usWideDate returns UTC−12 calendar date', () => {
  it('for any arbUTCTimestamp: result equals UTC calendar date of (timestamp − 12 hours)', () => {
    fc.assert(
      fc.property(arbUTCTimestamp, (ts: number) => {
        const result = usWideDate(ts);
        const shifted = new Date(ts - 43_200_000);
        expect(result).toEqual({
          year: shifted.getUTCFullYear(),
          month: shifted.getUTCMonth() + 1,
          day: shifted.getUTCDate(),
        });
      }),
      { numRuns: 200 },
    );
  });

  it('Jan 1 boundary: before 12:00 UTC Jan 1 returns Dec 31 of prior year; at or after returns Jan 1', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1990, max: 2070 }),
        (year: number) => {
          const noon = Date.UTC(year, 0, 1, 12, 0, 0, 0);

          // 1 ms before noon
          const before = usWideDate(noon - 1);
          expect(before).toEqual({ year: year - 1, month: 12, day: 31 });

          // exactly noon
          const atNoon = usWideDate(noon);
          expect(atNoon).toEqual({ year, month: 1, day: 1 });

          // 1 ms after noon
          const after = usWideDate(noon + 1);
          expect(after).toEqual({ year, month: 1, day: 1 });
        },
      ),
      { numRuns: 100 },
    );
  });
});
