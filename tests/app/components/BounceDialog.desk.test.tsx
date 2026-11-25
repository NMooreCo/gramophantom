// The Bounce dialog's desk statements and the "Dry stems" toggle (mixing-desk task 7.6).
// The node project has no DOM, so the dialog is rendered to static markup, as BounceDialog.test.tsx does.
// Validates: Requirements 7.4, 7.6, 8.4, 8.5, 8.13, 8.14, 10.8
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import type { OutputPlan } from "../../../src/app/audio/mixParams.js";
import { ALL_SILENT_MESSAGE } from "../../../src/app/engine/stemBounce.js";
import type { BounceResult } from "../../../src/app/engine/bounce.js";
import { BounceDialog, getDryStems, setDryStems } from "../../../src/app/screens/SeanceTable/BounceDialog.js";
import type { BounceDialogProps } from "../../../src/app/screens/SeanceTable/BounceDialog.js";
import type { BounceOutcome } from "../../../src/app/screens/SeanceTable/bounceDeliver.js";
import {
  channelStatement,
  recordsStatement,
  skippedStatement,
  STEMS_MASTER_NOTE,
  stemsStatement,
  tailStatement,
} from "../../../src/app/screens/SeanceTable/bounceFacts.js";

const html = (over: Partial<BounceDialogProps> = {}): string =>
  renderToStaticMarkup(
    createElement(BounceDialog, {
      target: "song",
      start: () => new Promise<BounceResult>(() => undefined),
      deliver: () => new Promise<BounceOutcome>(() => undefined),
      onClose: () => undefined,
      announce: () => undefined,
      ...over,
    }),
  );

const mono: OutputPlan = { channels: 1, cause: null, tailSeconds: 0 };
const panOnly: OutputPlan = { channels: 2, cause: "pan", tailSeconds: 0 };
const roomOnly: OutputPlan = { channels: 2, cause: "room", tailSeconds: 1.84 };
const both: OutputPlan = { channels: 2, cause: "pan-and-room", tailSeconds: 2 };

describe("bounce statements (exact strings)", () => {
  it("states mono, or stereo with its cause", () => {
    expect(channelStatement(mono)).toBe("Mono");
    expect(channelStatement(panOnly)).toBe("Stereo, because the mix uses pan");
    expect(channelStatement(roomOnly)).toBe("Stereo, because the mix uses a room");
    expect(channelStatement(both)).toBe("Stereo, because the mix uses pan and a room");
  });

  it("states the added tail to one decimal, and nothing when there is none", () => {
    expect(tailStatement(mono)).toBeNull();
    expect(tailStatement(roomOnly)).toBe("Room tail added: 1.8 seconds");
    expect(tailStatement(both)).toBe("Room tail added: 2.0 seconds");
  });

  it("states the stems choice, the master note and the records", () => {
    expect(stemsStatement("mixed")).toBe("Stems: mixed");
    expect(stemsStatement("dry")).toBe("Stems: dry");
    expect(STEMS_MASTER_NOTE).toBe("The master level and master chain are not applied to stems");
    expect(recordsStatement([])).toBeNull();
    expect(recordsStatement(["Down Home Blues", "Second Record"])).toBe("Records in this bounce: Down Home Blues, Second Record");
  });

  it("names skipped tracks with their reason", () => {
    expect(skippedStatement([{ id: "drums", name: "Drums" } as never])).toBeNull();
    expect(
      skippedStatement([
        { id: "lane:voice", name: "Voice", reason: "muted" } as never,
        { id: "drums", name: "Drums", reason: "solo on another strip" } as never,
      ]),
    ).toBe("Skipped: Voice (muted), Drums (solo on another strip).");
    expect(ALL_SILENT_MESSAGE).toBe("Every track is silent in the mix. Un-mute one, or take one off solo.");
  });
});

describe("BounceDialog with the desk statements", () => {
  afterEach(() => setDryStems(false));

  it("shows the statements the dialog is given, as a labelled list", () => {
    const describeLines = (dry: boolean): string[] => [
      channelStatement(roomOnly),
      tailStatement(roomOnly) ?? "",
      stemsStatement(dry ? "dry" : "mixed"),
      STEMS_MASTER_NOTE,
      recordsStatement(["Down Home Blues"]) ?? "",
    ];
    const out = html({ offerDry: true, describe: describeLines });
    expect(out).toContain('aria-label="What this bounce makes"');
    expect(out).toContain("Stereo, because the mix uses a room");
    expect(out).toContain("Room tail added: 1.8 seconds");
    expect(out).toContain("Stems: mixed");
    expect(out).toContain("The master level and master chain are not applied to stems");
    expect(out).toContain("Records in this bounce: Down Home Blues");
    expect(out).not.toContain("Stems: dry");
  });

  it("shows Mono with no tail line for a default mix", () => {
    const out = html({ describe: () => [channelStatement(mono)] });
    expect(out).toContain("<li>Mono</li>");
    expect(out).not.toContain("Room tail");
  });

  it("offers the Dry stems toggle only for a stem bounce, off by default and reporting its state", () => {
    expect(getDryStems()).toBe(false);
    expect(html()).not.toContain("Dry stems");
    const out = html({ offerDry: true });
    expect(out).toMatch(/<button[^>]*aria-pressed="false"[^>]*>Dry stems<\/button>/);
    expect(out).toContain("bounce-dialog__dry");
  });

  it("shows the toggle pressed and the dry statement once Dry stems is on, and keeps it for the visit only", () => {
    setDryStems(true);
    const out = html({ offerDry: true, describe: (dry) => [stemsStatement(dry ? "dry" : "mixed")] });
    expect(out).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Dry stems<\/button>/);
    expect(out).toContain("Stems: dry");
    setDryStems(false);
    expect(html({ offerDry: true })).toMatch(/aria-pressed="false"[^>]*>Dry stems/);
  });
});
