// Feature: rights-gate | Property P2 (R1.3)
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/rights/gate.js';
import type { CalendarDate, GateInput } from '../../src/rights/types.js';
import { arbDate } from './generators.js';

function highConf<T>(value: T) {
  return { value, confidence: 'high' as const };
}

/** A fully valid record that would clear if evaluated far enough in the future. */
function validBase(): GateInput {
  return {
    recording: {
      issueYear: highConf(1925),
      catalogNumber: 'OKeh-40321',
      sourceUrl: highConf('https://example.com/source'),
      isUSIssue: highConf(true),
    },
    song: {
      rightsYear: highConf(1900),
      isTraditional: highConf(false),
      versionRegistration: highConf(null),
    },
  };
}

/**
 * Produces records with at least one required field that is missing or below high confidence.
 * Does NOT include the case where rightsYear is null on a traditional tune,
 * because that is NOT a missing field for traditional tunes.
 */
const arbMissingOrUncertain: fc.Arbitrary<GateInput> = fc.oneof(
  // issueYear null
  fc.constant({ ...validBase(), recording: { ...validBase().recording, issueYear: null } }),
  // issueYear medium confidence
  fc.constant({
    ...validBase(),
    recording: { ...validBase().recording, issueYear: { value: 1925, confidence: 'medium' as const } },
  }),
  // issueYear low confidence
  fc.constant({
    ...validBase(),
    recording: { ...validBase().recording, issueYear: { value: 1925, confidence: 'low' as const } },
  }),
  // catalogNumber null
  fc.constant({ ...validBase(), recording: { ...validBase().recording, catalogNumber: null } }),
  // catalogNumber blank
  fc.constant({ ...validBase(), recording: { ...validBase().recording, catalogNumber: '   ' } }),
  // sourceUrl null
  fc.constant({ ...validBase(), recording: { ...validBase().recording, sourceUrl: null } }),
  // sourceUrl medium
  fc.constant({
    ...validBase(),
    recording: { ...validBase().recording, sourceUrl: { value: 'https://example.com', confidence: 'medium' as const } },
  }),
  // sourceUrl blank (empty string) at high confidence
  fc.constant({
    ...validBase(),
    recording: { ...validBase().recording, sourceUrl: { value: '', confidence: 'high' as const } },
  }),
  // sourceUrl whitespace-only at high confidence
  fc.constant({
    ...validBase(),
    recording: { ...validBase().recording, sourceUrl: { value: '   ', confidence: 'high' as const } },
  }),
  // isUSIssue null
  fc.constant({ ...validBase(), recording: { ...validBase().recording, isUSIssue: null } }),
  // isUSIssue medium
  fc.constant({
    ...validBase(),
    recording: { ...validBase().recording, isUSIssue: { value: true, confidence: 'medium' as const } },
  }),
  // isTraditional null
  fc.constant({
    ...validBase(),
    song: { ...validBase().song, isTraditional: null },
  }),
  // isTraditional medium
  fc.constant({
    ...validBase(),
    song: { ...validBase().song, isTraditional: { value: false, confidence: 'medium' as const } },
  }),
  // versionRegistration outer-null
  fc.constant({
    ...validBase(),
    song: { ...validBase().song, versionRegistration: null },
  }),
  // versionRegistration medium confidence
  fc.constant({
    ...validBase(),
    song: { ...validBase().song, versionRegistration: { value: null, confidence: 'medium' as const } },
  }),
  // rightsYear null on NON-traditional song
  fc.constant({
    ...validBase(),
    song: { ...validBase().song, isTraditional: highConf(false), rightsYear: null },
  }),
  // rightsYear medium confidence
  fc.constant({
    ...validBase(),
    song: { ...validBase().song, rightsYear: { value: 1900, confidence: 'medium' as const } },
  }),
);

describe('P2 — Any missing or uncertain field implies locked', () => {
  it('for any record with at least one missing/uncertain required field: status is locked', () => {
    fc.assert(
      fc.property(arbMissingOrUncertain, arbDate, (input: GateInput, date: CalendarDate) => {
        const result = evaluate(input, date);

        // Guard: reason must not start with "internal error:"
        expect(result.reason.startsWith('internal error:')).toBe(false);

        expect(result.status).toBe('locked');
      }),
      { numRuns: 200 },
    );
  });
});
