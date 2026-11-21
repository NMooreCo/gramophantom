// Feature: rights-gate | Property P1 (R1.2)
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/rights/gate.js';
import { MMA_BASELINE_YEAR } from '../../src/rights/recording.js';
import type { CalendarDate, GateInput } from '../../src/rights/types.js';
import { arbDate, arbRecord, arbRecordAndDate } from './generators.js';

/**
 * Independently compute the expected recording term end date from the formulas
 * in rights-rules.md (do NOT import recording.ts or song.ts).
 */
function expectedRecordingFreeYear(issueYear: number): number {
  if (issueYear < 1923) return Math.max(issueYear + 100, MMA_BASELINE_YEAR);
  return issueYear + 101; // 1923–1946
}

function dateGe(a: CalendarDate, b: CalendarDate): boolean {
  if (a.year !== b.year) return a.year > b.year;
  if (a.month !== b.month) return a.month > b.month;
  return a.day >= b.day;
}

describe('P1 — Cleared implies both terms ended', () => {
  it('for any arbRecord × arbDate: if cleared, both recording and song terms ended', () => {
    let clearedCount = 0;

    fc.assert(
      fc.property(arbRecord, arbDate, (input: GateInput, date: CalendarDate) => {
        const result = evaluate(input, date);

        // Guard: reason must never start with "internal error:"
        expect(result.reason.startsWith('internal error:')).toBe(false);

        if (result.status !== 'cleared') return;
        clearedCount++;

        // Recording term check (independent formula)
        const issueYear = input.recording.issueYear?.value;
        expect(typeof issueYear).toBe('number');
        const freeYear = expectedRecordingFreeYear(issueYear as number);
        expect(
          dateGe(date, { year: freeYear, month: 1, day: 1 }),
        ).toBe(true);

        // Song term check (independent formula)
        const song = input.song;
        const isTraditional =
          song.isTraditional?.confidence === 'high' && song.isTraditional.value === true;
        const vrConf = song.versionRegistration?.confidence === 'high';
        const vrInner = vrConf ? song.versionRegistration?.value : undefined;

        if (isTraditional) {
          if (vrInner != null) {
            // Traditional with registration
            const freeDate = { year: vrInner.year + 96, month: 1, day: 1 };
            expect(dateGe(date, freeDate)).toBe(true);
          }
          // Traditional with no registration: always free — no check needed
        } else {
          // Non-traditional
          const ry = song.rightsYear?.value;
          expect(typeof ry).toBe('number');
          let songFreeYear = (ry as number) + 96;
          if (vrInner != null) {
            const regFree = vrInner.year + 96;
            if (regFree > songFreeYear) songFreeYear = regFree;
          }
          expect(dateGe(date, { year: songFreeYear, month: 1, day: 1 })).toBe(true);
        }
      }),
      { numRuns: 200 },
    );

    expect(clearedCount).toBeGreaterThan(0);
  });

  it('using arbRecordAndDate (boundary-tied dates): if cleared, both terms ended', () => {
    let clearedCount = 0;

    fc.assert(
      fc.property(arbRecordAndDate, ({ input, date }) => {
        const result = evaluate(input, date);

        expect(result.reason.startsWith('internal error:')).toBe(false);

        if (result.status !== 'cleared') return;
        clearedCount++;

        const issueYear = input.recording.issueYear?.value;
        expect(typeof issueYear).toBe('number');
        const freeYear = expectedRecordingFreeYear(issueYear as number);
        expect(dateGe(date, { year: freeYear, month: 1, day: 1 })).toBe(true);

        const song = input.song;
        const isTraditional =
          song.isTraditional?.confidence === 'high' && song.isTraditional.value === true;
        const vrConf = song.versionRegistration?.confidence === 'high';
        const vrInner = vrConf ? song.versionRegistration?.value : undefined;

        if (isTraditional) {
          if (vrInner != null) {
            expect(dateGe(date, { year: vrInner.year + 96, month: 1, day: 1 })).toBe(true);
          }
        } else {
          const ry = song.rightsYear?.value;
          expect(typeof ry).toBe('number');
          let songFreeYear = (ry as number) + 96;
          if (vrInner != null) {
            const regFree = vrInner.year + 96;
            if (regFree > songFreeYear) songFreeYear = regFree;
          }
          expect(dateGe(date, { year: songFreeYear, month: 1, day: 1 })).toBe(true);
        }
      }),
      { numRuns: 200 },
    );

    expect(clearedCount).toBeGreaterThan(0);
  });
});
