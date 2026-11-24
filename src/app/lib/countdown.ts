// Time left until the next arrivals. Pure: the caller supplies the clock reading.

export interface Countdown {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  arrived: boolean;
}

/** January 1 of `year` at 12:00 UTC, in milliseconds. `year` comes from `nextArrivalYear`. */
export function arrivalTargetMs(year: number): number {
  return Date.UTC(year, 0, 1, 12, 0, 0, 0);
}

/**
 * The moment a record becomes free in the US-wide sense of the rights gate: its free-on date at 12:00 UTC, the
 * time by which that date has begun in every US time zone (the gate's own rule, which also runs the unlock job).
 * Null when `freeOn` is not YYYY-MM-DD.
 */
export function unlockMs(freeOn: string): number | null {
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(freeOn);
  if (m === null) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  return Number.isFinite(ms) ? ms : null;
}

/** The next unlock among the arriving records' free-on dates, or January 1 of `fallbackYear` when none is usable. */
export function nextUnlockMs(freeOns: readonly string[], fallbackYear: number): number {
  const times = freeOns.map(unlockMs).filter((t): t is number => t !== null);
  return times.length > 0 ? Math.min(...times) : arrivalTargetMs(fallbackYear);
}

/**
 * The recording year of the class that unlocks next. A recording enters the US public domain on January 1 of its
 * issue year plus 101, so the class that unlocks on January 1, 2027 is the class of 1926. The records' own issue
 * years decide it (the earliest one); with none, it is the unlock year minus 101. Never the unlock year itself.
 */
export function classYear(issueYears: readonly number[], unlockYear: number): number {
  const years = issueYears.filter((y) => Number.isInteger(y) && y > 0);
  return years.length > 0 ? Math.min(...years) : unlockYear - 101;
}

/** The band's heading. `recordingYear` is the class's recording year (see classYear), not the unlock year. */
export function classHeading(recordingYear: number): string {
  return `The class of ${recordingYear} arrives on New Year\u2019s Day`;
}

export function countdown(nowMs: number, targetMs: number): Countdown {
  const left = targetMs - nowMs;
  if (!Number.isFinite(left) || left <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, arrived: true };
  }
  const total = Math.floor(left / 1000);
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
    arrived: false,
  };
}
