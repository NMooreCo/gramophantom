import type { CalendarDate } from './types.js';

/**
 * Returns the latest calendar date that has fully begun in every US time zone
 * (UTC−12 to UTC−5). Computed as the UTC calendar date of (utcTimestamp − 12 hours).
 * This means January 1 is returned for timestamps at or after 12:00:00 UTC on
 * January 1, and December 31 of the prior year for timestamps before that.
 */
export function usWideDate(utcTimestamp: number): CalendarDate {
  const shifted = new Date(utcTimestamp - 43_200_000); // subtract 12 hours
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/**
 * Returns true when `date` is the same day as or later than `other`.
 * Compares year first, then month, then day.
 */
export function isOnOrAfter(date: CalendarDate, other: CalendarDate): boolean {
  if (date.year !== other.year) return date.year > other.year;
  if (date.month !== other.month) return date.month > other.month;
  return date.day >= other.day;
}
