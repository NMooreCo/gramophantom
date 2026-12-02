// Pure abuse-limit decisions for POST /api/songs. No I/O, no clock reads: every
// function takes the counter and/or `now` (ms since epoch) as an argument.

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** Counted requests one Visitor_Key may make in an hour. The next one is refused. */
export const HOURLY_LIMIT = 20;
/** New songs the shop stores per UTC day. The next new one is refused. */
export const DAILY_CAP = 200;

export interface VisitorWindow {
  readonly key: string;
  readonly windowStart: number;
  readonly count: number;
}

export interface DailyCounter {
  readonly day: string;
  readonly count: number;
}

/** Start (ms since epoch, UTC) of the hour that contains `now`. */
export function hourWindowStart(now: number): number {
  return Math.floor(now / HOUR_MS) * HOUR_MS;
}

/** True when `count` requests are already counted this hour, so this request is refused. */
export function hourlyLimitExceeded(count: number): boolean {
  return count >= HOURLY_LIMIT;
}

/** The UTC day of `now` as "YYYY-MM-DD". */
export function dayKeyOf(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** True when `count` new songs are already stored today, so another new one is refused. */
export function dailyCapExceeded(count: number): boolean {
  return count >= DAILY_CAP;
}

/** Whole seconds until the current UTC hour ends. Always at least 1. */
export function secondsUntilHourEnd(now: number): number {
  const end = hourWindowStart(now) + HOUR_MS;
  return Math.max(1, Math.ceil((end - now) / 1000));
}

/** Whole seconds until the current UTC day ends. Always at least 1. */
export function secondsUntilDayEnd(now: number): number {
  const end = Math.floor(now / DAY_MS) * DAY_MS + DAY_MS;
  return Math.max(1, Math.ceil((end - now) / 1000));
}
