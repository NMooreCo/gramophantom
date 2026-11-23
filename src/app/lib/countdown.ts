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
