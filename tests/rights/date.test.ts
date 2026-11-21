import { describe, expect, it } from 'vitest';
import { isOnOrAfter, usWideDate } from '../../src/rights/date.js';

describe('isOnOrAfter', () => {
  it('returns true when both dates are the same day', () => {
    expect(isOnOrAfter({ year: 2026, month: 1, day: 1 }, { year: 2026, month: 1, day: 1 })).toBe(
      true,
    );
  });

  it('returns false when date is the day before other', () => {
    expect(isOnOrAfter({ year: 2025, month: 12, day: 31 }, { year: 2026, month: 1, day: 1 })).toBe(
      false,
    );
  });

  it('returns true when date is the day after other', () => {
    expect(isOnOrAfter({ year: 2026, month: 1, day: 2 }, { year: 2026, month: 1, day: 1 })).toBe(
      true,
    );
  });

  it('returns true when date is a later month in the same year', () => {
    expect(isOnOrAfter({ year: 2026, month: 2, day: 1 }, { year: 2026, month: 1, day: 1 })).toBe(
      true,
    );
  });

  it('returns true when date is a later year', () => {
    expect(isOnOrAfter({ year: 2027, month: 1, day: 1 }, { year: 2026, month: 1, day: 1 })).toBe(
      true,
    );
  });
});

describe('usWideDate', () => {
  it('returns Dec 31 of the prior year for timestamps just before 12:00 UTC Jan 1', () => {
    // 11:59:59.999 UTC on Jan 1 2026
    const ts = Date.UTC(2026, 0, 1, 11, 59, 59, 999);
    expect(usWideDate(ts)).toEqual({ year: 2025, month: 12, day: 31 });
  });

  it('returns Jan 1 for timestamps at exactly 12:00 UTC Jan 1', () => {
    // 12:00:00.000 UTC on Jan 1 2026
    const ts = Date.UTC(2026, 0, 1, 12, 0, 0, 0);
    expect(usWideDate(ts)).toEqual({ year: 2026, month: 1, day: 1 });
  });

  it('returns Jan 1 for timestamps after 12:00 UTC Jan 1', () => {
    // 13:00:00 UTC on Jan 1 2026
    const ts = Date.UTC(2026, 0, 1, 13, 0, 0, 0);
    expect(usWideDate(ts)).toEqual({ year: 2026, month: 1, day: 1 });
  });

  it('returns a mid-year date correctly', () => {
    // 2026-06-15 15:00:00 UTC — subtracting 12h gives 2026-06-15 03:00:00 UTC
    const ts = Date.UTC(2026, 5, 15, 15, 0, 0, 0);
    expect(usWideDate(ts)).toEqual({ year: 2026, month: 6, day: 15 });
  });
});
