import { isOnOrAfter } from './date.js';
import type { CalendarDate, SongInput, SongRuleResult } from './types.js';

/**
 * Classifies the song and returns a SongRuleResult.
 *
 * Pre-conditions (enforced by gate.ts before calling this function):
 *   - versionRegistration is not outer-null
 *   - versionRegistration.confidence === 'high'
 *   - isTraditional is not null
 *   - isTraditional.confidence === 'high'
 *   - For non-traditional: rightsYear is not null and rightsYear.confidence === 'high'
 *     and Number.isInteger(rightsYear.value)
 *   - For non-traditional with version registration: Number.isInteger(versionRegistration.value.year)
 */
export function evaluateSong(input: SongInput, evalDate: CalendarDate): SongRuleResult {
  // At this point versionRegistration is guaranteed non-outer-null and high confidence
  // (gate.ts enforces this). We can safely access it.
  const vr = input.versionRegistration!; // outer-null excluded by gate

  const isTraditional =
    input.isTraditional !== null && input.isTraditional.confidence === 'high'
      ? input.isTraditional.value
      : false;

  if (isTraditional) {
    // Traditional path: freeOn comes solely from version registration (if any)
    if (vr.value === null) {
      // No registration — traditional tune is free
      return { rule: 'traditional', freeOn: null, ended: true };
    } else {
      // Has a version registration — term runs from registration year
      const freeOn: CalendarDate = { year: vr.value.year + 96, month: 1, day: 1 };
      return {
        rule: 'traditional',
        freeOn,
        ended: isOnOrAfter(evalDate, freeOn),
      };
    }
  }

  // Non-traditional path
  // gate.ts guarantees rightsYear is non-null and high confidence here
  const rightsYear = input.rightsYear!.value;
  const songFreeYear = rightsYear + 96;

  let freeYear = songFreeYear;
  if (vr.value !== null) {
    // Version registration exists — take the later of the two
    const regFreeYear = vr.value.year + 96;
    if (regFreeYear > freeYear) freeYear = regFreeYear;
  }

  const freeOn: CalendarDate = { year: freeYear, month: 1, day: 1 };
  return {
    rule: 'song-term',
    freeOn,
    ended: isOnOrAfter(evalDate, freeOn),
  };
}
