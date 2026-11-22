// Type-level check for task 6.1 (design "Open Decisions and Spikes", item 3).
// Nothing imports this file and it is never run. `tsc -p scripts/spike/tsconfig.json` (part of
// `npm run typecheck`) resolves the two wavesurfer imports and checks the call shapes below.
// Whether the empty-URL load really draws is a runtime question; this only pins the types.
import WaveSurfer from "wavesurfer.js";
import RegionsPlugin, { type Region } from "wavesurfer.js/plugins/regions";

/** `ws.load("", [peaks], duration)`: draw a waveform from peaks with no audio source. */
export function drawFromPeaks(ws: WaveSurfer, peaks: Float32Array, duration: number): Promise<void> {
  return ws.load("", [peaks], duration);
}

/** The phrase card keeps one region and has drag selection on. */
export function addRegionsPlugin(ws: WaveSurfer): { plugin: ReturnType<typeof RegionsPlugin.create>; stopDragging: () => void } {
  const plugin = ws.registerPlugin(RegionsPlugin.create());
  const stopDragging = plugin.enableDragSelection({ color: "rgba(255, 200, 120, 0.25)" });
  return { plugin, stopDragging };
}

export function regionSpan(region: Region): { start: number; end: number } {
  return { start: region.start, end: region.end };
}
