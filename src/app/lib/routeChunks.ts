// first-load R1, R3: the route chunks. Each screen other than the shop floor loads by dynamic import,
// through one shared loader, so a prefetch on hover or focus and the route itself use the same import.
import { lazyOnce } from "./lazyOnce.js";

export type RouteChunk = "record" | "seance" | "export";

export const loadTurntable = lazyOnce(() => import("../screens/Turntable/Turntable.js"));
export const loadSeance = lazyOnce(() => import("../screens/SeanceTable/SeanceTable.js"));
export const loadExport = lazyOnce(() => import("../screens/ExportSheet/ExportSheet.js"));
// The shared-song page is its own chunk. (SongPage.tsx has an unrelated function of the same name that loads its data.)
export const loadSongPage = lazyOnce(() => import("../screens/SongPage/SongPage.js"));

const LOADERS: Record<RouteChunk, () => Promise<unknown>> = {
  record: loadTurntable,
  seance: loadSeance,
  export: loadExport,
};

/** Starts loading a route's chunk. A failure is ignored here: the loader forgets it, and the route open tries again. */
export function prefetchRoute(chunk: RouteChunk, loaders: Readonly<Record<RouteChunk, () => Promise<unknown>>> = LOADERS): void {
  loaders[chunk]().catch(() => undefined);
}
