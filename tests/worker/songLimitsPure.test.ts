import { describe, expect, it } from "vitest";
import {
  dailyCapExceeded,
  dayKeyOf,
  hourlyLimitExceeded,
  hourWindowStart,
  secondsUntilDayEnd,
  secondsUntilHourEnd,
} from "../../src/worker/routes/songLimits.js";

// Fixed clock: 2026-03-05 14:30:15.250 UTC
const NOW = Date.UTC(2026, 2, 5, 14, 30, 15, 250);

describe("hourly limit", () => {
  it("allows the 20th request and refuses the 21st", () => {
    expect(hourlyLimitExceeded(0)).toBe(false);
    expect(hourlyLimitExceeded(19)).toBe(false); // this is the 20th
    expect(hourlyLimitExceeded(20)).toBe(true); // this would be the 21st
    expect(hourlyLimitExceeded(500)).toBe(true);
  });

  it("starts a window on the hour, and moves it at the boundary", () => {
    const start = Date.UTC(2026, 2, 5, 14);
    expect(hourWindowStart(NOW)).toBe(start);
    expect(hourWindowStart(start)).toBe(start);
    expect(hourWindowStart(start - 1)).toBe(start - 3_600_000);
    expect(hourWindowStart(start + 3_600_000 - 1)).toBe(start);
    expect(hourWindowStart(start + 3_600_000)).toBe(start + 3_600_000);
  });
});

describe("daily cap", () => {
  it("allows the 200th new song and refuses the 201st", () => {
    expect(dailyCapExceeded(0)).toBe(false);
    expect(dailyCapExceeded(199)).toBe(false); // this is the 200th
    expect(dailyCapExceeded(200)).toBe(true); // this would be the 201st
  });

  it("keys the day in UTC and rolls over at midnight UTC", () => {
    expect(dayKeyOf(NOW)).toBe("2026-03-05");
    expect(dayKeyOf(Date.UTC(2026, 2, 5, 23, 59, 59, 999))).toBe("2026-03-05");
    expect(dayKeyOf(Date.UTC(2026, 2, 6, 0, 0, 0, 0))).toBe("2026-03-06");
    expect(dayKeyOf(Date.UTC(2026, 11, 31, 23, 59, 59, 999))).toBe("2026-12-31");
    expect(dayKeyOf(Date.UTC(2027, 0, 1))).toBe("2027-01-01");
  });
});

describe("Retry-After seconds", () => {
  it("counts up to the end of the hour, rounding up", () => {
    // 29 min 44.75 s left in the hour -> 1785 s
    expect(secondsUntilHourEnd(NOW)).toBe(1785);
    expect(secondsUntilHourEnd(Date.UTC(2026, 2, 5, 14))).toBe(3600);
  });

  it("counts up to the end of the UTC day, rounding up", () => {
    // 9 h 29 min 44.75 s left -> 34185 s
    expect(secondsUntilDayEnd(NOW)).toBe(34185);
    expect(secondsUntilDayEnd(Date.UTC(2026, 2, 5))).toBe(86400);
  });

  it("is at least 1 on the last millisecond of the hour and the day", () => {
    expect(secondsUntilHourEnd(Date.UTC(2026, 2, 5, 14, 59, 59, 999))).toBe(1);
    expect(secondsUntilDayEnd(Date.UTC(2026, 2, 5, 23, 59, 59, 999))).toBe(1);
  });

  it("is always at least 1 across many instants", () => {
    for (let t = NOW; t < NOW + 7_200_000; t += 59_999) {
      expect(secondsUntilHourEnd(t)).toBeGreaterThanOrEqual(1);
      expect(secondsUntilHourEnd(t)).toBeLessThanOrEqual(3600);
      expect(secondsUntilDayEnd(t)).toBeGreaterThanOrEqual(1);
      expect(secondsUntilDayEnd(t)).toBeLessThanOrEqual(86400);
    }
  });
});
