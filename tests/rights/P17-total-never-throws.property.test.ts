// Feature: rights-gate | Property P17 (R1.6, R1.7)
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluate, evaluateDisc } from '../../src/rights/gate.js';
import type { CalendarDate, DiscInput, GateInput } from '../../src/rights/types.js';
import { arbDate } from './generators.js';

function highConf<T>(value: T) {
  return { value, confidence: 'high' as const };
}

/** A fully valid record that clears on Jan 1 2026. */
function clearedRecord(): GateInput {
  return {
    recording: {
      issueYear: highConf(1925),
      catalogNumber: 'OKeh-40321',
      sourceUrl: highConf('https://example.com'),
      isUSIssue: highConf(true),
    },
    song: {
      rightsYear: highConf(1900),
      isTraditional: highConf(false),
      versionRegistration: highConf(null),
    },
  };
}

const evalDate: CalendarDate = { year: 2026, month: 11, day: 14 };

describe('P17 — Gate is total, never throws', () => {
  it('for any arbitrary input: evaluate returns a result object and never throws', () => {
    fc.assert(
      fc.property(fc.anything(), arbDate, (input: unknown, date: CalendarDate) => {
        let result: ReturnType<typeof evaluate> | undefined;
        expect(() => {
          result = evaluate(input as GateInput, date);
        }).not.toThrow();
        expect(result).toBeDefined();
        expect(result?.status).toMatch(/^(cleared|locked)$/);
        expect(typeof result?.reason).toBe('string');
        expect((result?.reason.length ?? 0)).toBeGreaterThan(0);
      }),
      { numRuns: 200 },
    );
  });

  it('for any arbitrary disc input: evaluateDisc returns a result object and never throws', () => {
    fc.assert(
      fc.property(fc.anything(), arbDate, (input: unknown, date: CalendarDate) => {
        let result: ReturnType<typeof evaluateDisc> | undefined;
        expect(() => {
          result = evaluateDisc(input as DiscInput, date);
        }).not.toThrow();
        expect(result).toBeDefined();
        expect(result?.sideA.status).toMatch(/^(cleared|locked)$/);
        expect(result?.sideB.status).toMatch(/^(cleared|locked)$/);
      }),
      { numRuns: 200 },
    );
  });

  it('corrupted year fields stay locked on a far-future date, when any term computed from them would have ended', () => {
    // On 2026-11-14 a fractional year such as 1925.5 gives a term end of 2026.5, which is
    // still in the future, so the record is locked even without a whole-number check.
    // On a far-future date any computed term has ended, so only the validation keeps it locked.
    const farFuture: CalendarDate = { year: 2200, month: 6, day: 1 };
    const base = clearedRecord();
    expect(evaluate(base, farFuture).status).toBe('cleared'); // the base record does clear

    const withIssueYear = (value: number) =>
      ({
        ...base,
        recording: { ...base.recording, issueYear: { value, confidence: 'high' } },
      }) as unknown as GateInput;
    const withRightsYear = (value: number) =>
      ({
        ...base,
        song: { ...base.song, rightsYear: { value, confidence: 'high' } },
      }) as unknown as GateInput;
    const withRegYear = (year: number) =>
      ({
        ...base,
        song: { ...base.song, versionRegistration: { value: { year }, confidence: 'high' } },
      }) as unknown as GateInput;

    const corrupted: Array<[string, GateInput]> = [
      ['issueYear 1925.5', withIssueYear(1925.5)],
      ['rightsYear 1899.5', withRightsYear(1899.5)],
      ['registration year 1899.5', withRegYear(1899.5)],
      ['issueYear 195', withIssueYear(195)],
      ['rightsYear 190', withRightsYear(190)],
      ['registration year 192', withRegYear(192)],
    ];
    for (const [name, input] of corrupted) {
      expect(evaluate(input, farFuture).status, name).toBe('locked');
    }
  });

  it('corrupted fields each produce locked, never cleared', () => {
    // isUSIssue.value as string "false"
    const corrupt1 = {
      ...clearedRecord(),
      recording: {
        ...clearedRecord().recording,
        isUSIssue: { value: 'false', confidence: 'high' },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt1, evalDate).status).toBe('locked');

    // issueYear.value as NaN
    const corrupt2 = {
      ...clearedRecord(),
      recording: {
        ...clearedRecord().recording,
        issueYear: { value: NaN, confidence: 'high' },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt2, evalDate).status).toBe('locked');

    // rightsYear.value as string "1930"
    const corrupt3 = {
      ...clearedRecord(),
      song: {
        ...clearedRecord().song,
        rightsYear: { value: '1930', confidence: 'high' },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt3, evalDate).status).toBe('locked');

    // versionRegistration.value.year as undefined
    const corrupt4 = {
      ...clearedRecord(),
      song: {
        ...clearedRecord().song,
        versionRegistration: { value: { year: undefined }, confidence: 'high' },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt4, evalDate).status).toBe('locked');

    // issueYear.confidence as undefined (not exactly 'high')
    const corrupt5 = {
      ...clearedRecord(),
      recording: {
        ...clearedRecord().recording,
        issueYear: { value: 1925, confidence: undefined },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt5, evalDate).status).toBe('locked');

    // isUSIssue.confidence as "High" (wrong case — not exactly 'high')
    const corrupt6 = {
      ...clearedRecord(),
      recording: {
        ...clearedRecord().recording,
        isUSIssue: { value: true, confidence: 'High' },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt6, evalDate).status).toBe('locked');

    // issueYear.value as 1925.5 (non-integer)
    const corrupt7 = {
      ...clearedRecord(),
      recording: {
        ...clearedRecord().recording,
        issueYear: { value: 1925.5, confidence: 'high' },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt7, evalDate).status).toBe('locked');

    // rightsYear.value as 1899.5 (non-integer)
    const corrupt8 = {
      ...clearedRecord(),
      song: {
        ...clearedRecord().song,
        rightsYear: { value: 1899.5, confidence: 'high' },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt8, evalDate).status).toBe('locked');

    // versionRegistration.value.year as 1899.5 (non-integer)
    const corrupt9 = {
      ...clearedRecord(),
      song: {
        ...clearedRecord().song,
        versionRegistration: { value: { year: 1899.5 }, confidence: 'high' },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt9, evalDate).status).toBe('locked');

    // issueYear.value as 195 (below EARLIEST_PLAUSIBLE_YEAR)
    const corrupt10 = {
      ...clearedRecord(),
      recording: {
        ...clearedRecord().recording,
        issueYear: { value: 195, confidence: 'high' },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt10, evalDate).status).toBe('locked');

    // rightsYear.value as 190 (below EARLIEST_PLAUSIBLE_YEAR)
    const corrupt11 = {
      ...clearedRecord(),
      song: {
        ...clearedRecord().song,
        rightsYear: { value: 190, confidence: 'high' },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt11, evalDate).status).toBe('locked');

    // versionRegistration.value.year as 192 (below EARLIEST_PLAUSIBLE_YEAR)
    const corrupt12 = {
      ...clearedRecord(),
      song: {
        ...clearedRecord().song,
        versionRegistration: { value: { year: 192 }, confidence: 'high' },
      },
    } as unknown as GateInput;
    expect(evaluate(corrupt12, evalDate).status).toBe('locked');
  });
});
