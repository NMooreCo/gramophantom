// The Program's context, built from a Project's Scenes and Pad banks and the record's Lanes.
// Pure: lifted out of Table so the Song page can build the same context.
import type { PadBank } from "../../audio/padBank.js";
import type { SceneSlot } from "../../audio/sceneModel.js";
import type { ProgramContext } from "../../audio/trackPlan.js";
import type { LaneModel } from "../../lib/seance.js";

export function programContextOf(
  project: { scenes: readonly SceneSlot[]; banks: readonly PadBank[] },
  lanes: readonly LaneModel[],
): ProgramContext {
  return {
    scenes: project.scenes,
    banks: project.banks,
    lanes: lanes
      .filter((l) => l.kind !== "original")
      .map((l) => ({ kind: l.kind, label: l.label, greyed: l.type === "withheld" })),
    hasOriginal: lanes.some((l) => l.kind === "original" && l.type !== "withheld"),
  };
}
