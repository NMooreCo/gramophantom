# Design Document: first-load

## Overview

The shop floor pays for every screen today because `src/app/App.tsx` imports `Turntable`, `SeanceTable` and `ExportSheet` statically. This design moves the three screens behind `React.lazy` with one shared loader per route, draws the wait in the screens' own frames so nothing moves, prefetches on hover and focus, adds an entry budget and per-chunk gzip report to `scripts/check-bundle.ts`, preloads the fonts of the first viewport from a small Vite plugin, renames the Patch bar's classes, and adds `scripts/first-load-check.ts`.

Findings that shape it:

- A source-map breakdown of the baseline entry (584,699 bytes of minified code) attributes 207 KB to React DOM, 158 KB to `screens/SeanceTable/`, 73 KB to `audio/`, 41 KB to `engine/`, 27 KB to `lib/`, 18 KB to `screens/Turntable/`, 16 KB to `screens/ShopFloor/`, 9 KB to `screens/ExportSheet/`, 8 KB to `api/` and 7 KB to `components/`. Nearly all of `audio/`, `engine/` and `lib/` is reached only from the three screens.
- The entry CSS (103 KB raw) holds every screen's styles. Vite splits CSS with the chunks, so it shrinks with the JS.
- The Turntable's and the Seance_Table's frames (header, back link, `main.tt-main`, footer) are styled in `turntable.css` and `seance.css`, which would move to the route chunks. `.screen:focus` and `.sr-only` live in `turntable.css` too, so the App's focus outline rule would arrive late.
- At baseline, the shop floor fetches six font files: Bodoni Moda normal and italic, Atkinson Hyperlegible 400 and 700, and Big Shoulders Display 600 and 800. IBM Plex Mono is not fetched. Text inside the first viewport at both sizes uses Bodoni Moda (normal and italic), Atkinson Hyperlegible 400 and 700, and Big Shoulders Display 800. Big Shoulders Display 600 draws text only below the fold. The fonts start about 1.6 s into a throttled load, after the JS and CSS.
- `.pb`, `.pb-field` and `.pb-btn` are defined in both `patchbar.css` and `padbank.css`. `padbank.css` comes later in the built CSS, so today each panel takes some properties from the other file: the Patch bar's buttons are pills from `padbank.css`, and every `.pb-btn` in the séance table takes `min-width: 44px` and the hover colours from `patchbar.css`.

## Architecture

```mermaid
flowchart TD
  main[main.tsx] --> App[App.tsx]
  App --> Shop[ShopFloor + shop.css]
  App --> Frame[components/ScreenFrame.tsx + frame.css]
  App --> RC[lib/routeChunks.ts]
  Shop --> RC
  RC -. "import()" .-> TT[Record_Page_Chunk: Turntable]
  RC -. "import()" .-> ST[Seance_Chunk: SeanceTable]
  RC -. "import()" .-> EX[Export_Chunk: ExportSheet]
  ST -. "import()" .-> TB[table chunk: Tone, engine]
  ST -. "import()" .-> GP[GuestPicker chunk]
  TB -. "import()" .-> SS[SignalsmithStretch chunk]
  TT --> Frame
  ST --> Frame
```

Solid arrows are static imports, dotted arrows dynamic ones. Rolldown puts modules shared by two route chunks into shared chunks that load with them.

## Components and Interfaces

### `src/app/lib/lazyOnce.ts` (pure)

```ts
export interface LazyOnce<T> { (): Promise<T>; peek(): T | undefined }
/** Wraps a loader so it runs at most once while pending or resolved. A rejection clears it, so the next call tries again. */
export function lazyOnce<T>(load: () => Promise<T>): LazyOnce<T>;
```

`peek()` returns the resolved value, or undefined before one exists.

### `src/app/lib/lazyScreen.ts`

```ts
export function lazyScreen<M, P extends object>(load: LazyOnce<M>, pick: (m: M) => ComponentType<P>): ComponentType<P>;
```

A first build used `React.lazy` alone. Measured on the Dev_Server, a click on a card whose chunk had been prefetched still showed the fallback, and React held it for its 300 ms minimum before the Turntable appeared (about 370 ms from click to title, against 124 ms at baseline). `React.lazy` suspends once even when its promise has already resolved. `lazyScreen` decides once per mount, with `useState(() => load.peek())`: if the chunk has loaded, it renders the screen directly, with no Suspense; otherwise it renders a `React.lazy` built on the same loader. The element type never changes under a mounted screen, so nothing remounts.

### `src/app/lib/routeChunks.ts`

```ts
export type RouteChunk = "record" | "seance" | "export";
export const loadTurntable: () => Promise<typeof import("../screens/Turntable/Turntable.js")>;
export const loadSeance: () => Promise<typeof import("../screens/SeanceTable/SeanceTable.js")>;
export const loadExport: () => Promise<typeof import("../screens/ExportSheet/ExportSheet.js")>;
/** Starts the chunk's import and ignores a failure (the route open retries). */
export function prefetchRoute(chunk: RouteChunk): void;
```

Each loader is `lazyOnce(() => import(...))`. `App.tsx` builds its lazy screens from the same loaders, so a prefetch and the route share one import (R3.3). `prefetchRoute` swallows the rejection (R3.4); `lazyOnce` has already cleared it.

### `src/app/components/ScreenFrame.tsx` and `frame.css` (entry)

```ts
export const RECORD_WAIT = "Bringing the record out from the back…";
export const SEANCE_WAIT = "Lighting the lamp…";
export const ROUTE_FAILED = "The shop could not be reached.";
export function RecordFrame(props: { children: ReactNode }): JSX.Element;   // div.shop.turntable, header.floor-head, back link, main.tt-main, footer
export function SeanceShell(props: { backTo: string; children: ReactNode }): JSX.Element; // div.shop.seance, header.st-top, main.tt-main, footer
export function RouteWait(props: { route: "record" | "seance"; backTo: string }): JSX.Element; // the frame + RECORD_WAIT or SEANCE_WAIT, class route-wait
export class RouteBoundary extends Component<{ route: "record" | "seance"; backTo: string; children: ReactNode }>; // on error: the frame + ROUTE_FAILED + Try again (reload)
```

`TurntableFrame` and `SeanceFrame` keep their exports and props and render `RecordFrame` and `SeanceShell`, so their markup is unchanged and the fallback is the same markup as the screen's own loading state (R2.1, R2.3). `frame.css` takes, unchanged, the rules the frames and the App shell need from `turntable.css` (`.screen:focus`, `.sr-only`, `.back-link`, `.back-link:hover`, `.tt-main` with its two media rules) and from `seance.css` (`.st-top`, `.st-top .back-link`, `.seance .tt-main`, and their phone rules). Those rules are removed from the original files. `.route-wait` is a marker class with no style.

### `src/app/App.tsx`

```tsx
const Turntable = lazyScreen(loadTurntable, (m) => m.Turntable);
const SeanceTable = lazyScreen(loadSeance, (m) => m.SeanceTable);
const ExportSheet = lazyScreen(loadExport, (m) => m.ExportSheet);
```

Each screen gets its own `RouteBoundary` and `Suspense`; record and séance use `RouteWait` as the fallback, the export sheet uses `null` (R2.4). The Shop_Floor stays a static import and outside every boundary. Routing, focus and scroll logic are unchanged (R1.7).

### Chunk markers

`Turntable.chunkMarker`, `SeanceTable.chunkMarker` and `ExportSheet.chunkMarker` hold `__GRAMOPHANTOM_TURNTABLE_CHUNK__`, `__GRAMOPHANTOM_SEANCE_CHUNK__` and `__GRAMOPHANTOM_EXPORT_CHUNK__`, assigned the way `createTable.chunkMarker` is, so minification keeps them. `check:bundle` fails when one is in an eager chunk (R4.5).

### Prefetch on the Shop_Floor

`SleeveCard`'s `li` gets `onPointerEnter` and `onFocus` (React's `onFocus` bubbles, so focus on the title link or the Preview button counts) that call `prefetchRoute("record")`. The Hero's "Tonight" link does the same. "Hear it built" and "Summon tonight's spirits" prefetch the chunk their target opens (`seance`, or `record` when the spirits are unknown). The Mini_Player's "Open record" link prefetches `record`. Prefetch only calls the loader: no state, no audio (R3.5).

### `scripts/check-bundle.ts`

```ts
export const ENTRY_GZIP_BUDGET: number; // bytes, set from the result (R4.3)
export const ROUTE_MARKERS: readonly string[];
export interface ChunkSize { file: string; raw: number; gzip: number; entry: boolean }
export function chunkSizes(files: Readonly<Record<string, string>>, entries: readonly string[]): ChunkSize[]; // sorted by file name
export function entryGzip(sizes: readonly ChunkSize[]): number; // the entry file plus its static imports (the chunks marked entry)
export function budgetFailures(sizes: readonly ChunkSize[], budget: number): string[];
export function formatSizes(sizes: readonly ChunkSize[]): string[];
```

`gzip` is `zlib.gzipSync(Buffer.from(text, "utf8")).length` at the default level (R4.4). `main()` prints the table, then adds the budget failures and the route-marker rule to the existing failure list.

### Font preloads (`vite.config.ts`)

A build-only plugin, `preloadFonts(files)`, runs in `transformIndexHtml` (order `post`) and, for each wanted font file name, finds the one built asset whose `names` (or `name`) holds that file name and injects `<link rel="preload" as="font" type="font/woff2" href="/assets/<hashed>" crossorigin>` into the head. It throws when a name matches no asset or more than one, so a renamed file cannot silently drop its preload. The list is `FIRST_VIEWPORT_FONTS` in `src/app/styles/firstViewportFonts.ts`. A first build preloaded the five first-viewport files measured above; on the throttled profile that delayed first paint (FCP 1676 ms against 1156 ms with no preloads), because the fonts compete with the entry JS for bandwidth. The owner chose to ship the two Bodoni Moda files only (normal and italic), which draw the hero heading, the LCP element (FCP about 1408 ms). The other three faces load from the stylesheet with `font-display: swap`. The `@font-face` rules keep `font-display: swap` (Fontsource's files and the two Bodoni rules in `fonts.css` already have it), and no `@font-face` is added or removed, so no unused face is fetched (R5.4).

### Patch bar classes

Every class in `PatchBar.tsx` and every selector in `patchbar.css` becomes `patchbar-*` (`.pb` becomes `.patchbar`, `.pb-row` becomes `.patchbar-row`, and so on). To keep computed styles unchanged (R6.3):

- `patchbar.css` takes the properties the Patch bar gets today from `padbank.css`: `.patchbar` `gap: var(--space-2)`; `.patchbar-field` `flex-direction: column`, `color: var(--parchment-3)`, `font-size: var(--text-small)`, and the `input` rule of `.pb-field input` (adds `box-sizing: border-box` and `min-width: 0` to `.patchbar-input`); `.patchbar-btn` the pill look (`border-radius: var(--pill)`, `background: transparent`, `color: var(--parchment-2)`, `font-size: var(--text-small)`) and `outline-offset: 3px` on focus.
- `padbank.css` takes the properties the pad bank family gets today from `patchbar.css`: `.pb` `max-width: 100%`, `color`, `font-family`, `font-size` and `line-height`; `.pb-field` `align-items: center`; `.pb-btn` `min-width: 44px` and the `:hover:not(:disabled)` rule.

The browser check confirms the result with computed-style comparisons before and after, read from the same elements.

### `scripts/first-load-check.ts`

Serves `.cloudflare/output/v1/workers/default/assets` from an in-process `node:http` server on `127.0.0.1` (gzip level 9 for text, SPA fallback to `index.html`, `/api/`, `/audio/` and `/mcp` piped to `http://localhost:5173`). Per viewport and run: a new context, CDP `Network.emulateNetworkConditions` (200,000 B/s down, 93,750 B/s up, 150 ms), `Emulation.setCPUThrottlingRate` 4, cache off; `PerformanceObserver`s for LCP and layout shifts installed by an init script; idle is no open request for 1 s after `load`. JS bytes are the `encodedDataLength` of finished `Script` requests. CLS is the largest session window. Route checks run unthrottled for the prefetch and needle drop (the init script wraps `window.Audio` to record `playing`), and throttled for the fallback, comparing the header box and the `main` top in the fallback and on the arrived page.

## Data Models

`results.json`: `{ [label]: { at, network, cpuSlowdown, runs, served, loads: { "1280x800" | "360x780": { median: { fcpMs, lcpMs, cls, jsBytes, totalBytes }, runs: LoadRun[] } }, route: RouteRun | null, checks: Check[], blockedRequests: string[] } }`. `LoadRun` keeps the script and font lists, preloaded fonts, loaded faces and first-viewport faces.

## Correctness Properties

### Property 1: A lazy route loader runs once and retries after a failure (P86)

For any sequence of calls to a `lazyOnce`-wrapped loader, interleaved with the loader's settlements (each resolving or rejecting), the loader runs again only after its previous run rejected; every call made while a run is pending or after it resolved returns that run's promise; and `peek()` returns the resolved value once a run has resolved and undefined before.

**Validates: Requirements 3.3, 3.4**

### Property 2: The entry budget fails exactly when the entry is over it (P87)

For any list of chunk sizes with any subset marked as entry, and any budget, `entryGzip` is the sum of the marked chunks' gzip sizes, `budgetFailures` returns exactly one failure, naming that sum and the budget, when the sum is greater than the budget and none otherwise, and `formatSizes` returns one line per chunk naming its file, raw and gzip size.

**Validates: Requirements 4.1, 4.2**

## Error Handling

| Situation | Behaviour |
| --- | --- |
| A prefetch fails | Ignored; the loader is cleared, so the next hover or the route open retries. |
| A route chunk fails when the route opens | `RouteBoundary` shows the screen's frame with "The shop could not be reached." and a "Try again" button that reloads. The hidden Shop_Floor is outside the boundary. |
| A wanted font file is not in the build | The Vite plugin throws and the build fails. |
| Entry over budget | `check:bundle` prints the size and budget and exits 1. |
| Dev_Server unreachable | `first-load-check.ts` exits 2 and starts nothing. |

## Testing Strategy

- P86 in `tests/app/lib/P86-lazy-once.property.test.ts` (fast-check, model-based over call and settle commands).
- P87 in `tests/app/build/P87-entry-budget.property.test.ts`.
- Unit tests: `routeChunks` prefetch swallows a rejection; `ScreenFrame` markup equals the frames' loading markup; `RouteWait` has `role="status"`; the Patch bar renders no `pb` class and `patchbar.css` has no `.pb` selector and `padbank.css` no `.patchbar` one; every `@font-face` reachable from `fonts.css` has `font-display: swap`; each `FIRST_VIEWPORT_FONTS` file is referenced by `fonts.css` or its imports, and the list is exactly the two Bodoni Moda files; `clsOf` and `median` from the measurement script.
- Existing tests that render `TurntableFrame` and `SeanceFrame` stay as they are and must pass.
- Browser: `first-load-check.ts` (baseline and after), `check-browser.ts`, `look-v2-shots.ts`, the first-visit checks and the guest scenario, each run alone in the foreground.
