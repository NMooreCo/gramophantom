import { isOnOrAfter } from './date.js';
import type { CalendarDate, RecordingRuleResult } from './types.js';

/** The year all pre-1923 recordings became free under the Music Modernization Act. */
export const MMA_BASELINE_YEAR = 2022;

/**
 * Given a validated integer issue year and the evaluation date, classifies
 * the recording under one of the three term rules and returns a
 * RecordingRuleResult. The caller (gate.ts) is responsible for validation;
 * this function assumes issueYear is a whole number.
 */
export function evaluateRecording(
  issueYear: number,
  evalDate: CalendarDate,
): RecordingRuleResult {
  if (issueYear < 1923) {
    const freeYear = Math.max(issueYear + 100, MMA_BASELINE_YEAR);
    const freeOn: CalendarDate = { year: freeYear, month: 1, day: 1 };
    return {
      rule: 'pre-1923',
      freeOn,
      ended: isOnOrAfter(evalDate, freeOn),
    };
  }

  if (issueYear <= 1946) {
    const freeOn: CalendarDate = { year: issueYear + 101, month: 1, day: 1 };
    return {
      rule: '1923-1946',
      freeOn,
      ended: isOnOrAfter(evalDate, freeOn),
    };
  }

  // issueYear > 1946
  return {
    rule: 'after-1946',
    freeOn: null,
    ended: false,
  };
}
