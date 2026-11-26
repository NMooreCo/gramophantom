import { DEFAULT_MIX } from "../../../src/app/audio/deskModel.js";
import { DEFAULT_ENDS } from "../../../src/app/audio/songEnds.js";
import { createElement } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PROJECT_FORMAT, serializeProject } from "../../../src/app/audio/projectSchema.js";
import type { ProjectFile } from "../../../src/app/audio/projectSchema.js";
import {
  IMPORT_CANCELLED,
  IMPORT_DONE,
  ProjectFileBar,
  READ_FAILED,
  SAVE_FAILED_NOTE,
} from "../../../src/app/screens/SeanceTable/ProjectFileBar.js";
import type { ProjectFileBarProps } from "../../../src/app/screens/SeanceTable/ProjectFileBar.js";
import { scanMarkup } from "../a11y/scan.js";
import { button, click, findAll, mount, textOf } from "./hookHarness.js";

const project = (recordId = "rec-1"): ProjectFile => ({
  format: PROJECT_FORMAT,
  schemaVersion: 5,
  banks: [{ id: "b1", name: "Bank A", pads: Array.from({ length: 16 }, () => null) }],
  recordId,
  tempo: 100,
  scenes: Array.from({ length: 8 }, () => null),
  song: [],
  patches: [],
  guests: [],
  mix: DEFAULT_MIX,
  intro: DEFAULT_ENDS.intro,
  ending: DEFAULT_ENDS.ending,
});

const baseProps = (over: Partial<ProjectFileBarProps> = {}): ProjectFileBarProps => ({
  project: project(),
  projectName: "My song",
  openRecordId: "rec-1",
  hasContent: false,
  userEntries: [],
  saveFailed: false,
  onImport: () => {},
  announce: () => {},
  saveText: () => {},
  ...over,
});

const choose = async (m: ReturnType<typeof mount>, text: string): Promise<void> => {
  const [input] = findAll(m.tree(), (t, p) => t === "input" && p["type"] === "file");
  const file = new File([text], "song.gramophantom.json", { type: "application/json" });
  await (input!.props["onChange"] as (e: unknown) => Promise<void>)({
    currentTarget: { files: [file], value: "x" },
  });
};
const status = (m: ReturnType<typeof mount>): string =>
  textOf(findAll(m.tree(), (_t, p) => p["role"] === "status")[0]);
const dialogs = (m: ReturnType<typeof mount>): number =>
  findAll(m.tree(), (t) => t === "dialog").length;
const markup = (tree: ReactElement): string => renderToStaticMarkup(tree);

describe("ProjectFileBar", () => {
  it("exports under <name>.gramophantom.json and announces it", () => {
    const saveText = vi.fn();
    const announce = vi.fn();
    const m = mount(ProjectFileBar, baseProps({ saveText, announce }));
    click(button(m.tree(), "Export project"));
    expect(saveText).toHaveBeenCalledTimes(1);
    const [fileName, text] = saveText.mock.calls[0]!;
    expect(fileName).toBe("My song.gramophantom.json");
    expect(text).toBe(serializeProject(project()));
    expect(announce).toHaveBeenCalledWith("Saved My song.gramophantom.json.");
    expect(status(m)).toBe("Saved My song.gramophantom.json.");
  });

  it("refuses a file that is not JSON, says so, and changes nothing", async () => {
    const onImport = vi.fn();
    const announce = vi.fn();
    const m = mount(ProjectFileBar, baseProps({ onImport, announce }));
    await choose(m, "not json at all");
    expect(onImport).not.toHaveBeenCalled();
    expect(dialogs(m)).toBe(0);
    expect(status(m)).toBe("That file is not readable as a project.");
    expect(announce).toHaveBeenCalledWith("That file is not readable as a project.");
  });

  it("refuses a project saved for another record", async () => {
    const onImport = vi.fn();
    const announce = vi.fn();
    const m = mount(ProjectFileBar, baseProps({ onImport, announce, hasContent: true }));
    await choose(m, serializeProject(project("other-record")));
    expect(onImport).not.toHaveBeenCalled();
    expect(dialogs(m)).toBe(0);
    expect(status(m)).toContain("different record");
    expect(announce).toHaveBeenCalledWith(status(m));
  });

  it("says so when the file cannot be read", async () => {
    const onImport = vi.fn();
    const readFile = vi.fn().mockRejectedValue(new Error("nope"));
    const m = mount(ProjectFileBar, baseProps({ onImport, readFile }));
    await choose(m, "{}");
    expect(onImport).not.toHaveBeenCalled();
    expect(status(m)).toBe(READ_FAILED);
  });

  it("loads a good project at once when the open song is empty", async () => {
    const onImport = vi.fn();
    const announce = vi.fn();
    const m = mount(ProjectFileBar, baseProps({ onImport, announce }));
    await choose(m, serializeProject({ ...project(), tempo: 120 }));
    expect(dialogs(m)).toBe(0);
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onImport.mock.calls[0]![0].project.tempo).toBe(120);
    expect(announce).toHaveBeenCalledWith(IMPORT_DONE);
  });

  it("asks first when the open song has content: Keep my song cancels", async () => {
    const onImport = vi.fn();
    const announce = vi.fn();
    const m = mount(ProjectFileBar, baseProps({ onImport, announce, hasContent: true }));
    await choose(m, serializeProject(project()));
    expect(onImport).not.toHaveBeenCalled();
    expect(dialogs(m)).toBe(1);

    click(button(m.tree(), "Keep my song"));
    expect(onImport).not.toHaveBeenCalled();
    expect(dialogs(m)).toBe(0);
    expect(announce).toHaveBeenCalledWith(IMPORT_CANCELLED);
  });

  it("asks first when the open song has content: Replace loads the project", async () => {
    const onImport = vi.fn();
    const announce = vi.fn();
    const m = mount(ProjectFileBar, baseProps({ onImport, announce, hasContent: true }));
    await choose(m, serializeProject({ ...project(), tempo: 140 }));
    click(button(m.tree(), "Replace"));
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onImport.mock.calls[0]![0].project.tempo).toBe(140);
    expect(dialogs(m)).toBe(0);
    expect(announce).toHaveBeenCalledWith(IMPORT_DONE);
  });

  it("shows the save-failed note only after a failed autosave", () => {
    const escaped = SAVE_FAILED_NOTE.replace("'", "&#x27;");
    expect(markup(createElement(ProjectFileBar, baseProps()))).not.toContain(escaped);
    expect(markup(createElement(ProjectFileBar, baseProps({ saveFailed: true })))).toContain(escaped);
  });

  it("passes the accessibility scan with and without the dialog open", async () => {
    expect(scanMarkup(markup(createElement(ProjectFileBar, baseProps({ saveFailed: true }))))).toEqual([]);
    const m = mount(ProjectFileBar, baseProps({ hasContent: true }));
    await choose(m, serializeProject(project()));
    expect(dialogs(m)).toBe(1);
    expect(scanMarkup(markup(m.tree()))).toEqual([]);
  });
});
