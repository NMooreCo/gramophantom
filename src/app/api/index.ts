import { createApi } from "./client.js";

export { ApiError, createApi } from "./client.js";
export type { Api, ApiOptions, Fetcher } from "./client.js";
export type { Arrivals, CrateContents, CrateSummary, ListItem, LoopPoint, RecordDetail, RecordRights, RecordSleeve, RecordStatus, SearchResult, StemInfo, WithheldStem } from "./types.js";

/** The app's one API instance, backed by the page's own fetch. */
export const api = createApi();
