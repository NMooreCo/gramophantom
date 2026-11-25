import { describe, expect, it } from "vitest";
import {
  ROOM_LABELS,
  announceText,
  formatLevel,
  formatPan,
  formatSend,
  levelWords,
  panWords,
  sendWords,
  skipReasonText,
  valueText,
} from "../../../src/app/audio/deskText.js";

describe("deskText display forms", () => {
  it("formats levels", () => {
    expect(formatLevel(-3.5)).toBe("-3.5 dB");
    expect(formatLevel(0)).toBe("0.0 dB");
    expect(formatLevel(3)).toBe("3.0 dB");
    expect(formatLevel(Number.NEGATIVE_INFINITY)).toBe("-inf");
    expect(formatLevel(-0.5)).toBe("-0.5 dB");
    expect(formatLevel(6)).toBe("6.0 dB");
    expect(formatLevel(-60)).toBe("-60.0 dB");
  });

  it("never shows a negative zero", () => {
    expect(formatLevel(-0)).toBe("0.0 dB");
    expect(formatLevel(-0.04)).toBe("0.0 dB");
    expect(formatPan(-0)).toBe("C");
    expect(formatSend(-0)).toBe("0%");
  });

  it("formats pans", () => {
    expect(formatPan(0)).toBe("C");
    expect(formatPan(-40)).toBe("L 40");
    expect(formatPan(100)).toBe("R 100");
  });

  it("formats sends", () => {
    expect(formatSend(30)).toBe("30%");
  });
});

describe("deskText spoken forms", () => {
  it("speaks levels", () => {
    expect(levelWords(-3.5)).toBe("minus 3.5 decibels");
    expect(levelWords(0)).toBe("0 decibels");
    expect(levelWords(-0)).toBe("0 decibels");
    expect(levelWords(3)).toBe("plus 3 decibels");
    expect(levelWords(Number.NEGATIVE_INFINITY)).toBe("minus infinity decibels");
    expect(levelWords(-0.5)).toBe("minus 0.5 decibels");
    expect(levelWords(6)).toBe("plus 6 decibels");
    expect(levelWords(-60)).toBe("minus 60 decibels");
  });

  it("speaks pans", () => {
    expect(panWords(0)).toBe("centre");
    expect(panWords(-0)).toBe("centre");
    expect(panWords(-40)).toBe("40 left");
    expect(panWords(100)).toBe("100 right");
  });

  it("speaks sends", () => {
    expect(sendWords(30)).toBe("30 percent");
    expect(sendWords(-0)).toBe("0 percent");
  });
});

describe("deskText labels and sentences", () => {
  it("labels the four rooms", () => {
    expect(ROOM_LABELS).toEqual({
      off: "Off",
      parlour: "Parlour",
      "dance-hall": "Dance hall",
      "picture-palace": "Picture palace",
    });
  });

  it("names the three skip reasons", () => {
    expect(skipReasonText("muted")).toBe("muted");
    expect(skipReasonText("solo-elsewhere")).toBe("solo on another strip");
    expect(skipReasonText("level-off")).toBe("level at minus infinity");
  });

  it("announces a gesture with spaces", () => {
    expect(announceText("Voice", "level", levelWords(-3.5))).toBe("Voice level minus 3.5 decibels");
  });

  it("builds the comma form of R13.9", () => {
    expect(valueText("Voice", "level", levelWords(-3.5))).toBe("Voice level, minus 3.5 decibels");
    expect(valueText("Voice", "pan", panWords(-40))).toBe("Voice pan, 40 left");
    expect(valueText("Voice", "pan", panWords(0))).toBe("Voice pan, centre");
    expect(valueText("Voice", "room send", sendWords(30))).toBe("Voice room send, 30 percent");
    expect(valueText("Master", "level", levelWords(0))).toBe("Master level, 0 decibels");
  });
});
