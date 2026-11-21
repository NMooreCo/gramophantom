import { usWideDate } from "../rights/index.js";
import type { CalendarDate } from "../rights/index.js";

/**
 * The US-wide date for a timestamp, or `null` when the timestamp is not a finite
 * number or the date falls outside 1800 to 2100. Callers treat `null` as a refusal.
 */
export function currentUsWideDate(now: number): CalendarDate | null {
  if (typeof now !== "number" || !Number.isFinite(now)) return null;
  const date = usWideDate(now);
  if (
    !Number.isFinite(date.year) ||
    !Number.isFinite(date.month) ||
    !Number.isFinite(date.day) ||
    date.year < 1800 ||
    date.year > 2100
  ) {
    return null;
  }
  return date;
}
