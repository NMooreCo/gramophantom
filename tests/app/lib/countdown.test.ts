import { describe, expect, it } from "vitest";
import { arrivalTargetMs, countdown } from "../../../src/app/lib/countdown.js";

describe("countdown", () => {
  const target = arrivalTargetMs(2027);

  it("targets January 1 at 12:00 UTC", () => {
    expect(new Date(target).toISOString()).toBe("2027-01-01T12:00:00.000Z");
  });

  it("gives zeros and arrived at the target", () => {
    expect(countdown(target, target)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0, arrived: true });
  });

  it("gives zeros and arrived after the target", () => {
    expect(countdown(target + 5000, target)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0, arrived: true });
  });

  it("splits the time left into days, hours, minutes and seconds", () => {
    const left = ((3 * 24 + 4) * 60 + 5) * 60 + 6;
    expect(countdown(target - left * 1000, target)).toEqual({
      days: 3,
      hours: 4,
      minutes: 5,
      seconds: 6,
      arrived: false,
    });
  });

  it("one second before the target is not arrived", () => {
    expect(countdown(target - 1000, target)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1, arrived: false });
  });

  it("treats a bad clock reading as arrived", () => {
    expect(countdown(Number.NaN, target).arrived).toBe(true);
  });
});
