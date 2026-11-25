// Project file wiring: an accepted import replaces the Project through useProject; a refused one changes nothing.
// MidiConnect renders without calling any MIDI API.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { emptyScene, SCENE_SLOTS } from "../../../src/app/audio/sceneModel";
import type { SceneSlot } from "../../../src/app/audio/sceneModel";
import { exportProjectFile, importProjectFile } from "../../../src/app/lib/projectFile";
import { initialProject } from "../../../src/app/lib/projectState";
import { createStore } from "../../../src/app/lib/store";
import type { StorageLike } from "../../../src/app/lib/store";
import { MidiConnect } from "../../../src/app/screens/SeanceTable/MidiConnect";
import { useProject } from "../../../src/app/screens/SeanceTable/useProject";
import { renderHook } from "../renderHook";

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const mount = () => renderHook(() => useProject({ recordId: "rec-1", store: createStore(new MemoryStorage()) }));

function projectText(tempo: number): string {
  const p = initialProject("rec-1", tempo);
  const scenes: SceneSlot[] = [...p.scenes];
  scenes[0] = { ...emptyScene("Verse"), padSteps: [{ bank: "b1", pad: 2 }, ...Array<null>(15).fill(null)] };
  while (scenes.length < SCENE_SLOTS) scenes.push(null);
  return exportProjectFile({ ...p, scenes, song: [{ sceneIndex: 0, bars: 4 }] }, "Test").text;
}

describe("project import wiring", () => {
  it("a confirmed import replaces scenes, song and tempo", () => {
    const h = mount();
    const result = importProjectFile(projectText(120), "rec-1", true, h.current.userLibrary);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.needsConfirmation).toBe(true);
    h.current.replaceProject(result);
    expect(h.current.tempo).toBe(120);
    expect(h.current.scenes[0]?.name).toBe("Verse");
    expect(h.current.song).toHaveLength(1);
    expect(h.current.selectedScene).toBe(0);
    h.unmount();
  });

  it("a refused import leaves the Project as it was", () => {
    const h = mount();
    const before = h.current.currentProject();
    const wrongRecord = importProjectFile(projectText(120).replace("rec-1", "rec-2"), "rec-1", true);
    const notJson = importProjectFile("not json", "rec-1", true);
    expect(wrongRecord.ok).toBe(false);
    expect(notJson.ok).toBe(false);
    // Nothing is handed to replaceProject, so the state is untouched.
    expect(h.current.currentProject()).toEqual(before);
    h.unmount();
  });
});

describe("MidiConnect mount", () => {
  it("shows the button and calls no MIDI API on mount", () => {
    const requestMIDIAccess = vi.fn();
    const html = renderToStaticMarkup(
      <MidiConnect
        onNoteOn={vi.fn()}
        onNoteOff={vi.fn()}
        recordKey={null}
        scaleMode={false}
        announce={vi.fn()}
        navigator={{ requestMIDIAccess }}
      />,
    );
    expect(html).toContain("Connect MIDI");
    expect(requestMIDIAccess).not.toHaveBeenCalled();
  });
});
