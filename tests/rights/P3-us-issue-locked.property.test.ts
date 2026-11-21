// Feature: rights-gate | Property P3 (R1.4)
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/rights/gate.js';
import type { CalendarDate, Confident, GateInput } from '../../src/rights/types.js';
import { arbDate } from './generators.js';

function highConf<T>(value: T): Confident<T> {
  return { value, confidence: 'high' };
}

/**
 * Produces fully valid records (every field high confidence, issueYear ≤ 1946)
 * with isUSIssue varied across three cases:
 *   - null
 *   - medium or low confidence
 *   - high confidence false
 */
function arbVariedUSIssue(): fc.Arbitrary<{ input: GateInput; kind: 'null' | 'uncertain' | 'foreign' }> {
  const base: GateInput = {
    recording: {
      issueYear: highConf(1925),
      catalogNumber: 'OKeh-40321',
      sourceUrl: highConf('https://example.com/source'),
      isUSIssue: highConf(true), // overridden below
    },
    song: {
      rightsYear: highConf(1900),
      isTraditional: highConf(false),
      versionRegistration: highConf(null),
    },
  };

  return fc.oneof(
    // null case
    fc.constant({
      input: { ...base, recording: { ...base.recording, isUSIssue: null } } as GateInput,
      kind: 'null' as const,
    }),
    // uncertain case
    fc
      .constantFrom('medium' as const, 'low' as const)
      .map((c) => ({
        input: {
          ...base,
          recording: { ...base.recording, isUSIssue: { value: true, confidence: c } },
        } as GateInput,
        kind: 'uncertain' as const,
      })),
    // foreign case
    fc.constant({
      input: { ...base, recording: { ...base.recording, isUSIssue: highConf(false) } } as GateInput,
      kind: 'foreign' as const,
    }),
  );
}

describe('P3 — Non-US issue implies locked', () => {
  it('isUSIssue null, uncertain, or high-confidence false all produce locked', () => {
    fc.assert(
      fc.property(arbVariedUSIssue(), arbDate, ({ input, kind }, date: CalendarDate) => {
        const result = evaluate(input, date);
        expect(result.status).toBe('locked');
        if (kind === 'foreign') {
          expect(result.lockReason).toBe('foreign');
        }
      }),
      { numRuns: 300 },
    );
  });
});
