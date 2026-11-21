// Feature: rights-gate | Property P24 (R1.2)
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/rights/gate.js';
import type { GateInput } from '../../src/rights/types.js';

function highConf<T>(value: T) {
  return { value, confidence: 'high' as const };
}

/**
 * Builds a record whose recording term ends in year (issueYear + 101) and whose
 * song free-on year is songFreeYear (must be > issueYear + 101 for this test to
 * exercise the song-term boundary).
 */
function makeRecord(issueYear: number, songFreeYear: number, url: string): GateInput {
  return {
    recording: {
      issueYear: highConf(issueYear),
      catalogNumber: `P24-${issueYear}`,
      sourceUrl: highConf(url),
      isUSIssue: highConf(true),
    },
    song: {
      rightsYear: highConf(songFreeYear - 96),
      isTraditional: highConf(false),
      versionRegistration: highConf(null),
    },
  };
}

function makeRecordWithReg(issueYear: number, regFreeYear: number, url: string): GateInput {
  return {
    recording: {
      issueYear: highConf(issueYear),
      catalogNumber: `P24R-${issueYear}`,
      sourceUrl: highConf(url),
      isUSIssue: highConf(true),
    },
    song: {
      rightsYear: highConf(issueYear - 5), // earlier than registration
      isTraditional: highConf(false),
      versionRegistration: highConf({ year: regFreeYear - 96 }),
    },
  };
}

function makeTraditionalWithReg(issueYear: number, regFreeYear: number, url: string): GateInput {
  return {
    recording: {
      issueYear: highConf(issueYear),
      catalogNumber: `P24T-${issueYear}`,
      sourceUrl: highConf(url),
      isUSIssue: highConf(true),
    },
    song: {
      rightsYear: null,
      isTraditional: highConf(true),
      versionRegistration: highConf({ year: regFreeYear - 96 }),
    },
  };
}

describe('P24 — Song-term boundary', () => {
  it(
    'locked on Dec 31 of (songFreeYear - 1) and cleared on Jan 1 of songFreeYear — plain song path',
    () => {
      let count = 0;

      fc.assert(
        fc.property(
          // issueYear 1923–1930 so recording free-on is issueYear + 101 (not the pre-1923 rule)
          fc.integer({ min: 1923, max: 1930 }),
          // song free-on year must be strictly after recording free-on year
          fc.integer({ min: 1, max: 20 }),
          fc.webUrl(),
          (issueYear: number, extraYears: number, url: string) => {
            const recordingFreeYear = issueYear + 101;
            const songFreeYear = recordingFreeYear + extraYears; // strictly later

            const input = makeRecord(issueYear, songFreeYear, url);

            const dec31 = { year: songFreeYear - 1, month: 12, day: 31 };
            const jan1 = { year: songFreeYear, month: 1, day: 1 };

            const resultDec31 = evaluate(input, dec31);
            const resultJan1 = evaluate(input, jan1);

            expect(resultDec31.status).toBe('locked');
            expect(resultDec31.lockReason).toBe('song-term-running');
            expect(resultJan1.status).toBe('cleared');

            count++;
          },
        ),
        { numRuns: 100 },
      );

      expect(count).toBeGreaterThan(0);
    },
  );

  it(
    'locked on Dec 31 of (regFreeYear - 1) and cleared on Jan 1 of regFreeYear — later version registration path',
    () => {
      let count = 0;

      fc.assert(
        fc.property(
          fc.integer({ min: 1923, max: 1930 }),
          fc.integer({ min: 1, max: 20 }),
          fc.webUrl(),
          (issueYear: number, extraYears: number, url: string) => {
            const recordingFreeYear = issueYear + 101;
            const regFreeYear = recordingFreeYear + extraYears;

            const input = makeRecordWithReg(issueYear, regFreeYear, url);

            const dec31 = { year: regFreeYear - 1, month: 12, day: 31 };
            const jan1 = { year: regFreeYear, month: 1, day: 1 };

            const resultDec31 = evaluate(input, dec31);
            const resultJan1 = evaluate(input, jan1);

            expect(resultDec31.status).toBe('locked');
            expect(resultDec31.lockReason).toBe('song-term-running');
            expect(resultJan1.status).toBe('cleared');

            count++;
          },
        ),
        { numRuns: 100 },
      );

      expect(count).toBeGreaterThan(0);
    },
  );

  it(
    'locked on Dec 31 of (regFreeYear - 1) and cleared on Jan 1 of regFreeYear — traditional tune with registration',
    () => {
      let count = 0;

      fc.assert(
        fc.property(
          fc.integer({ min: 1923, max: 1930 }),
          fc.integer({ min: 1, max: 20 }),
          fc.webUrl(),
          (issueYear: number, extraYears: number, url: string) => {
            const recordingFreeYear = issueYear + 101;
            const regFreeYear = recordingFreeYear + extraYears;

            const input = makeTraditionalWithReg(issueYear, regFreeYear, url);

            const dec31 = { year: regFreeYear - 1, month: 12, day: 31 };
            const jan1 = { year: regFreeYear, month: 1, day: 1 };

            const resultDec31 = evaluate(input, dec31);
            const resultJan1 = evaluate(input, jan1);

            expect(resultDec31.status).toBe('locked');
            expect(resultDec31.lockReason).toBe('song-term-running');
            expect(resultJan1.status).toBe('cleared');

            count++;
          },
        ),
        { numRuns: 100 },
      );

      expect(count).toBeGreaterThan(0);
    },
  );
});
