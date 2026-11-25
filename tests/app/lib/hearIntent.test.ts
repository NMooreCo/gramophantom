import { beforeEach, describe, expect, it } from "vitest";
import { setHearIntent, takeHearIntent } from "../../../src/app/lib/hearIntent.js";

describe("Hear_Intent", () => {
  beforeEach(() => void takeHearIntent("x"));
  it("is taken once", () => {
    setHearIntent("a", "play");
    expect(takeHearIntent("a")).toEqual({ id: "a", kind: "play" });
    expect(takeHearIntent("a")).toBeNull();
  });
  it("a different record's table finds nothing and still clears it", () => {
    setHearIntent("a", "no-stems");
    expect(takeHearIntent("b")).toBeNull();
    expect(takeHearIntent("a")).toBeNull();
  });
  it("nothing was set: nothing is taken", () => {
    expect(takeHearIntent("a")).toBeNull();
  });
});