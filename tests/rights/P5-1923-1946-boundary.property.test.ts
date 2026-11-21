// Feature: rights-gate | Property P5 (R1.2)
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/rights/gate.js';
import type { GateInput } from '../../src/rights/types.js';

function highConf<T>(value: T) {
  return { value, confidence: 'high' as const };
}

describe('P5 — 1923–1946 recording-term boundary', () => {
  it('locked on Dec 31 of issueYear+100 and cleared on Jan 1 of issueYear+101', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1923, max: 1946 }),
        (issueYear: number) => {
          // Song term ended well before boundary dates
          const input: GateInput = {
            recording: {
              issueYear: highConf(issueYear),
              catalogNumber: `CAT-${issueYear}`,
              sourceUrl: highConf('https://example.com'),
              isUSIssue: highConf(true),
            },
            song: {
              rightsYear: highConf(1850), // freeYear = 1946 — well past
              isTraditional: highConf(false),
              versionRegistration: highConf(null),
            },
          };

          const dec31 = { year: issueYear + 100, month: 12, day: 31 };
          const jan1 = { year: issueYear + 101, month: 1, day: 1 };

          const resultDec31 = evaluate(input, dec31);
          const resultJan1 = evaluate(input, jan1);

          expect(resultDec31.status).toBe('locked');
          expect(resultJan1.status).toBe('cleared');
        },
      ),
      { numRuns: 100 },
    );
  });
});
