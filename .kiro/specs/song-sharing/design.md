# Design Document

## Overview

Song-sharing adds two Worker routes (`POST /api/songs`, `GET /api/songs/<id>`), one pure module shared by the App and the Worker (`canonicalizeSharedProject` and the Song_Id hash), a D1 migration (`0002`), a Share_Control in Arrange, a read-only Song_Page built from the existing Séance table, and a Listening_Room section on the shop floor driven by a new, empty-by-default data file.

No rule about what is free lives in the new code. Every check against a Used_Record goes through `deps.policy` and `lookupSide`, exactly as `src/worker/routes/api.ts` already does it. The new module's only job is turning an arbitrary, parsed Project into one that carries nobody's typed words and nothing outside the Identifier_Shape, and deriving a stable id from the result.

The riskiest fact already surfaced by the requirements research: `parseProjectText` accepts a wider shape for several Identifier_Fields (patch ids up to 64 characters of any text, lane keys and phrase kinds of any text, slice lanes up to 64 characters of any text) than anything the App ever generates. Requirement 4.5 deliberately narrows the Worker's Identifier_Shape to what the App generates, which is narrower than the parser. This is a second, independent check the Worker runs after `parseProjectText` succeeds — it is not a loosening or a tightening of the parser itself, and the parser is not touched.

## Architecture

```mermaid
flowchart LR
    subgraph App
        ShareControl[Share_Control] -->|POST JSON project| ApiClient[app/api/client.ts]
        SongPage[Song_Page #/song/id] -->|GET| ApiClient
        ListeningRoom[Listening_Room] -->|GET record + song| ApiClient
    end
    ApiClient -->|fetch| Router[worker/router.ts]
    Router --> HandleApi[worker/routes/api.ts<br/>handleApi]
    HandleApi -->|/api/songs POST, /api/songs/id GET| SongsRoute[worker/routes/songs.ts]
    SongsRoute --> Shared[app/audio/sharedProject.ts<br/>canonicalizeSharedProject, songId]
    SongsRoute --> Common[worker/routes/common.ts<br/>lookupSide]
    SongsRoute --> Limits[worker/routes/songLimits.ts]
    SongsRoute --> D1[(D1: shared_songs,<br/>rate-limit tables)]
    Common --> Policy[deps.policy]
```

The shared module lives at `src/app/audio/sharedProject.ts`. It is pure (no I/O, no clock, no `AudioContext`), takes a `ProjectFile` and the Guest catalog titles it needs, and returns a canonical `ProjectFile`. Per the structure rules, `src/app/audio/` is pure and the Worker may import it (the Worker already imports `src/app/audio/projectSchema.ts` facts in this spec's own requirements text); this file follows the same rule. It imports nothing from `src/worker/`, `src/catalog/` or `src/rights/`, and nothing in `src/rights/` or `tests/rights/` changes.

The new Worker route file, `src/worker/routes/songs.ts`, is wired into `handleApi`'s existing `switch` as one more `resource` case, alongside `crates`, `records`, `search` and `arrivals`. It is a sibling of `api.ts`'s other per-resource functions, not a new top-level router entry — `router.ts` is unchanged, because every `/api/*` path already reaches `handleApi`.

## Components and Interfaces

### `src/app/audio/sharedProject.ts` (pure, shared by App and Worker)

```ts
export type IdentifierField = "patch-id" | "lane-key" | "phrase-kind" | "slice-lane";

export interface IdentifierRefusal {
  readonly ok: false;
  readonly field: IdentifierField;
}

export interface CanonicalizeOk {
  readonly ok: true;
  readonly project: ProjectFile; // every Free_Text_Field holds its Neutral_Default
}

export type CanonicalizeResult = CanonicalizeOk | IdentifierRefusal;

/** A Guest_Record's title and artist as the catalog has it. Keyed by Guest_Entry id. */
export type GuestCatalogLookup = (guestId: string) => { title: string; artist: string } | null;

/**
 * Checks every Identifier_Field against its Identifier_Shape (Requirement 4.5), then replaces
 * every Free_Text_Field with its Neutral_Default. `guestCatalog` resolves a Guest_Entry's title
 * and artist from the catalog; the App passes a lookup that always answers null (it never has the
 * catalog's own guest title), so the App's own canonicalization before POST leaves the request's
 * Guest_Entry title/artist as whatever the Project already carries — the Worker is the only place
 * that overwrites them from the catalog (Requirement 4.8). Never throws.
 */
export function canonicalizeSharedProject(
  project: ProjectFile,
  guestCatalog: GuestCatalogLookup,
): CanonicalizeResult;

/** The Song_Id: first 16 base64url characters (A-Z a-z 0-9 - _) of the SHA-256 of the UTF-8 Canonical_Text. */
export function songId(canonicalText: string): Promise<string>;

export const SONG_ID_PATTERN: RegExp; // ^[A-Za-z0-9_-]{16}$
```

Why one function serves both Requirement 4.3 (App) and 4.1/4.8 (Worker): Requirement 4.7 requires the App and the Worker to canonicalize with the *same* pure function. The App calls `canonicalizeSharedProject(project, () => null)` before it ever builds the request body — this makes the body already carry Neutral_Defaults for Scene/Pad_Bank/Pad/Patch names (the App can compute these without the catalog) while leaving Guest_Entry title/artist untouched (the App has no catalog-independent way to compute them, and Requirement 4.8 reserves that replacement for the Worker). The Worker then calls the same function again with a real `guestCatalog` lookup backed by `lookupSide`, which is idempotent on every field the App already replaced (Requirement 4.11: calling the Neutral_Default function twice gives the same answer) and additionally replaces the Guest_Entry fields. Running it client-side first is not required for correctness (the Worker re-runs it and is the source of truth) — it exists only so the App never sends the Free_Text_Field text over the network in the first place, satisfying Requirement 1.3 ("no other value... in any Songs_API request") as literally as the schema allows, and limiting what a hand-made request against the Worker can see of a maker's typed text to nothing, by construction, before the network hop.

Identifier_Shape checks (Requirement 4.5), implemented with the constants already in the audio module so the shapes never drift from what the App generates:

| Identifier_Field | Shape | Source of truth reused |
|---|---|---|
| `patches[].id`, `scenes[].parts[].patchId` | a `FACTORY_PRESETS[].id`, or `user-<n>` (`n` a positive integer, no leading zeros) | `FACTORY_PRESETS` (`factoryPresets.ts`) id list; `/^user-[1-9][0-9]*$/` matches `nextUserId`'s output |
| keys of `scenes[].lanes` | Lane_Kind | see below |
| `scenes[].phrase.kind` | Lane_Kind | see below |
| `banks[].pads[].slice.lane` | Lane_Kind | see below |

Lane_Kind regex, matching exactly what `lanesOf`/`parseStemKind` produce: `/^(?:original|voice|band|instrument-[a-z0-9]+(?:-[a-z0-9]+)*)$/`, with the `instrument-<name>` tail additionally bounded to 1–40 characters after `instrument-` (the catalog's own `parseStemKind` bound, per the requirements' own finding that the catalog shape of 40 is used, not `guestEntry.ts`'s looser 52).

Requirement 4.6 (a synth part's `patchId` must still resolve to a factory or embedded patch) is kept by running this Identifier_Shape check *in addition to*, not instead of, the resolution check `validateProject` already performs before the Worker ever sees a parsed `ProjectFile` — the Worker calls `canonicalizeSharedProject` only after `parseProjectText` has already succeeded, so a `patchId` that is in shape but unresolved was already refused upstream, and the Identifier_Shape regex is never the only thing standing between a request and acceptance.

Free_Text_Field → Neutral_Default table (Requirement 4, "Neutral_Default" in the Glossary):

| Free_Text_Field | Neutral_Default | Computed from |
|---|---|---|
| `patches[].patch.name` (embedded Patch name) | `${ENGINE_NAMES[engine]} ${ordinal}` (e.g. "Sampler 1"), ordinal = 1-based position of this patch id among embedded patches of the same engine, in the Project's own `patches[]` array order | `patch.engine`, position — never the stored `name` |
| `scenes[].name` | the Scene's fixed letter (`SCENE_LETTERS[index]`, e.g. "A") — the index the Scene occupies in `scenes[]`, not any name the request carried. See "Scene names and the starters' vocabulary" below for why the starters' section names are not used | `scenes[]` array index |
| `banks[].name` | `Bank ${letter}`, `letter = bankLetter(index)` (`A`, `B`, ... by the bank's position in `banks[]`) | `banks[]` array index |
| `banks[].pads[].label` (filled Pad only) | `sliceLabel(pad.slice)` (`"<lane without instrument- prefix> <start.toFixed(2)> s"`, truncated to `MAX_PAD_LABEL`) | `pad.slice` (lane, start) — already a pure function of non-text content |
| `guests[].title` | the Host/Guest_Record's catalog `title`, looked up by `guestCatalog(guest.id)` | the catalog (Worker only; App's lookup always answers `null`, so the App leaves this field as sent and the Worker is solely responsible for the final value) |
| `guests[].artist` | the Host/Guest_Record's catalog `artist` (sleeve `performers`, falling back to `artist` exactly as `api.ts`'s `record()` composes it) | the catalog (Worker only) |

**Scene names and the starters' vocabulary.** The starters do give Scenes generated names: `starter.ts` builds its Scenes with `emptyScene(STARTER_SCENE_NAMES[i])`, where `STARTER_SCENE_NAMES = ["Intro", "Verse", "Chorus", "Break"]` ("Summon a starter" and "Write another take" both go through it). Those names are a function of the starter's own structure, not of a Scene's slot in any Project: a visitor can move, clear or rebuild Scenes, and a Scene a visitor made by hand is named by its letter. Nothing stored in a Scene says which role it plays (no role field exists), so index 0 of an arbitrary Project is not reliably an "Intro", and computing "Verse" or "Chorus" from index would put a wrong word on a hand-built song. The Neutral_Default therefore stays the Scene letter for every Scene, starter-built or not. A shared starter song shows "A, B, C, D" instead of "Intro, Verse, Chorus, Break"; the Song_Page's dance card still shows what it shows today for those letters. If a later spec adds a stored Scene role, `STARTER_SCENE_NAMES` is the vocabulary to use for it. Requirements check: `requirements.md` names "a Scene's letter" as the Scene's Neutral_Default (Glossary) and requires only that the default be a pure function of non-text content, so there is no conflict and no requirements change is needed.

When `guestCatalog(id)` answers `null` (the App's call, or a Guest_Entry whose record the Worker could not look up), `canonicalizeSharedProject` leaves that Guest_Entry's `title`/`artist` as given — the Worker never stores a song whose Used_Records are not all Cleared_Records (Requirement 2.6), so by the time the Worker's lookup would matter for storage, every Guest_Record has already resolved; a `null` only ever flows through the App's pre-POST call, never through acceptance.

### `src/worker/routes/songs.ts`

```ts
export async function handleSongs(request: Request, env: Env, deps: WorkerDeps, id: string | undefined): Promise<Response>;
```

Called from `handleApi`'s `switch` as a new `case "songs":`, mirroring the `records` case's shape (`a` is the optional id segment; `rest.length > 0` is already refused by the caller before this function runs, matching the existing segment-count discipline).

```
case "songs":
  if (a === undefined) return request.method === "POST" ? postSong(request, env, deps) : methodNotAllowed("POST");
  if (b !== undefined) return refusal();
  return request.method === "GET" ? getSong(env, deps, a) : methodNotAllowed("GET");
```

This keeps every other `/api/*` path's existing 405 behavior (`methodNotAllowed("GET")` from the top of `handleApi`) completely untouched — `handleApi`'s `if (request.method !== "GET") return methodNotAllowed("GET");` guard at the top must move to apply to every resource *except* `songs`, since `songs` is the only one that accepts POST. The design keeps that early guard but excepts the one path:

```
const url = new URL(request.url);
const segments = ...
const [, resource, a, b, ...rest] = segments;
if (resource !== "songs" && request.method !== "GET") return methodNotAllowed("GET");
if (rest.length > 0) return refusal();
switch (resource) { ... case "songs": ...above... }
```

This satisfies Requirement 2.10/2.11 exactly: every `/api/*` path other than `/api/songs` and `/api/songs/<id>` still answers 405 with `Allow: GET` to every non-GET method (unchanged — `tests/worker/api.test.ts`'s existing 405 assertions keep passing because `resource !== "songs"` is true for `crates`, `records`, `search`, `arrivals` and any unknown resource), while `/api/songs` answers 405 with `Allow: POST` to GET/PUT/PATCH/DELETE/HEAD/OPTIONS, and `/api/songs/<id>` answers 405 with `Allow: GET` to POST/PUT/PATCH/DELETE/OPTIONS (HEAD is accepted exactly as GET is, matching how other GET routes are expected to treat it, since `refusal()` already special-cases HEAD).

#### POST /api/songs — order of checks (Requirement 2, 5)

```
postSong(request, env, deps):
  1. Visitor_Key = await visitorKeyOf(request, env, deps)       # salted hash of CF-Connecting-IP
  2. if content-type media type !== "application/json": return 415 (plain text)   # R2.1 — before any counting
  3. rateLimited = await countRequest(env.DB, deps, Visitor_Key)  # R5.3: count BEFORE reading the body
     if rateLimited: return 429 + Retry-After (plain text)        # R5.4, R5.8: body never read/parsed
  4. body = await readCapped(request.body, MAX_SONG_BYTES=262144) # R2.2
     if body === "too-large": return 413 (plain text)
  5. parsed = parseProjectText(body)                              # R2.3
     if !parsed.ok: return 400 (plain text)
  6. canon = canonicalizeSharedProject(parsed.project, catalogLookup(env, deps))
     if !canon.ok: return 400 (plain text, names no value — R4.4)
  7. text = serializeProject(canon.project)                       # Canonical_Text
     if utf8Length(text) > MAX_SONG_BYTES: return 413              # R2.4
  8. date = today(deps); if date === null: return refusal()
  9. usedIds = [canon.project.recordId, ...canon.project.guests.map(g => g.id)]
     for each id in usedIds: lookupSide + decideRecordPage, exactly as record() in api.ts
     if any not Cleared_Record: return refusal(); store nothing              # R2.5, R2.6
  10. id = await songId(text)
  11. existing = SELECT id FROM shared_songs WHERE id = ?
      if existing: return 200 { id }                                        # R2.9 — no new row, no cap check
  12. if await dailyCapReached(env.DB, deps): return 429 + Retry-After        # R5.5, R5.6 — only for a NEW row
  13. INSERT OR IGNORE INTO shared_songs (id, project_text, stored_at) VALUES (id, text, deps.now())
  14. return 201 { id }
```

Step 11 before step 12 is what makes Requirement 5.6's "a request for an already stored song still answers that song's id" true even when the daily cap is reached: an already-known Canonical_Text never competes for the cap. Step 13 is `INSERT OR IGNORE`, so a race between two requests computing the same `id` (same Canonical_Text, concurrently) never throws and never double-counts against the cap (the cap counter in step 12 is incremented only immediately before the `INSERT OR IGNORE`, inside the same D1 `batch`, so a losing race still consumes no more than one cap slot and the winning row is what a following `GET` serves — see Data Models).

`today(deps)` returning `null` and D1/Policy throwing both resolve to the same `refusal()` path as `record()` already does (Requirement 2.13); `postSong` is itself wrapped by `dispatch`'s outer try/catch as a second line of defense, same as every other route.

#### GET /api/songs/<id> (Requirement 7)

```
getSong(env, deps, idSegment):
  1. id = parseId-like check against SONG_ID_PATTERN (not ID_PATTERN — Song_Ids are base64url, not catalog ids)
     if no match: return refusal()
  2. row = SELECT project_text FROM shared_songs WHERE id = ?
     if none: return refusal()
  3. reparsed = parseProjectText(row.project_text)     # R7.3: stored text no longer parsing -> Refusal
     if !reparsed.ok: return refusal()
  4. date = today(deps); if null: return refusal()
     usedIds = [reparsed.project.recordId, ...reparsed.project.guests.map(g => g.id)]
     for each id in usedIds: lookupSide + decideRecordPage, exactly as step 9 above, on every request
     if any not Cleared_Record: return refusal()
  5. etag = `"${id}"`  (a function of the Song_Id alone, per R7.5)
     if request header If-None-Match === etag AND step 4 passed: return 304 (no body) with the same Cache-Control/ETag
  6. return 200 { id, project: reparsed.project } with
       Cache-Control: public, max-age=60
       ETag: etag
```

Because step 4 re-runs on *every* request including the one that returns 304, a withdrawn Used_Record makes the very next request (304 candidate or not) a Refusal — satisfying Requirement 7.7 ("whatever has been cached by the Worker itself") since the Worker holds no cache of its own; only the browser's HTTP cache might hold a 60-second-old 200, and any request that actually reaches the Worker re-checks.

The Refusal returned by `getSong` at any of steps 1/2/3/4 must be the exact same `refusal()` call used elsewhere (Requirement 7.3, "byte-identical... compared with `expectRefusal`") — no bespoke 404 body is introduced.

### `src/worker/routes/songLimits.ts` — pure functions of counters and `deps.now`

Requirement 5.9 requires the limits to be pure functions of the counters and the clock, so they can be unit- and property-tested without D1:

```ts
export interface VisitorWindow { readonly key: string; readonly windowStart: number; readonly count: number; }

/** Current hour bucket start (ms) for `now`, UTC, so the window boundary is deterministic. */
export function hourWindowStart(now: number): number;

/** True when `count` counted requests already exist for `key` in `windowStart`'s hour. R5.4: 20 allowed, 21st refused. */
export function hourlyLimitExceeded(count: number): boolean; // count >= 20 means this (the 21st) is refused

export interface DailyCounter { readonly day: string; readonly count: number; }

/** Current UTC day key ("YYYY-MM-DD") for `now`. */
export function dayKeyOf(now: number): string;

export function dailyCapExceeded(count: number): boolean; // count >= 200

/** Seconds until the Visitor_Key's hourly window (or the day) resets, for Retry-After. */
export function secondsUntilHourEnd(now: number): number;
export function secondsUntilDayEnd(now: number): number;
```

`countRequest` and `dailyCapReached` in `songs.ts` read/write D1 (the impure shell) and delegate every decision to these pure functions: read the current counter row (if any), compute with the pure function, write back `count + 1` (an UPSERT keyed by `(visitor_key, window_start)` for the hourly table, and by `day` for the daily table) only when the request is not itself over the limit (an over-limit request still counts toward nothing further, matching R5.8 — nothing beyond the counter read happens).

### Worker wiring in `handleApi`

`handleApi` gains one import (`handleSongs` or the two functions it calls) and the `songs` case shown above; `router.ts`, `index.ts` and `deps.ts` are unchanged — `WorkerDeps` already carries `policy`, `now` and `log`, which is everything the songs route needs (no new dependency is injected; the salt lookup goes through `env.DB`, already bound).

### App: `src/app/api/client.ts`

Two additions to the existing `Api` interface and `createApi` factory, following the file's existing `run`/`getJson` helpers and `ApiError` shape:

```ts
export interface ShareResult { id: string }

export interface Api {
  // ...existing members unchanged...
  shareSong(projectText: string, signal?: AbortSignal): Promise<ShareResult>;
  sharedSong(id: string, signal?: AbortSignal): Promise<{ id: string; project: unknown }>;
}
```

`shareSong` posts with `{ method: "POST", headers: { "content-type": "application/json" }, body: projectText }`; a 429 response is distinguished by `res.status === 429` before the generic `!res.ok` throw (the existing `run` helper already carries `res.status` on `ApiError("status", ..., res.status)`, so the Share_Control's catch block checks `e.status === 429` rather than the client needing a new error kind). `sharedSong` is a plain `getJson` call whose body is handed to `parseProjectText` on the caller's side (the Song_Page validates the shape it gets back the same way any stored Project is validated, rather than trusting the wire JSON — this mirrors how `parseRecordDetail` never trusts the wire shape either).

### App: Share_Control

A new small component, `src/app/screens/SeanceTable/ShareControl.tsx`, rendered in `SongShelf`'s row in Arrange mode (`SeanceTable.tsx`'s existing `{hasStems && mode === "arrange" ? <div className="st-arrange"><SongShelf .../> ... )` block — the Share_Control is placed as a sibling immediately after `<SongShelf .../>`, inside `st-arrange`, per Requirement 1.1 "next to the Song_Shelf"). It takes `projectText: () => string` (the already-canonicalized-for-send text, built from `project.currentProject()` run through `canonicalizeSharedProject(..., () => null)` then `serializeProject`), `api.shareSong`, and renders:

- idle: a button "Share this song";
- sending: the button disabled, with adjoining text "Sending…" (a `role="status"` paragraph, satisfying Requirement 1.4 and 10.6's Live_Region text-not-colour rule via the existing `say()` Announcer);
- success: the link `https://gramophantom.com/#/song/<id>` as selectable text (an `<input readOnly>` sized to the content, or a `<span>` with `user-select: all`) next to a "Copy" button;
- failure: text per Requirement 1.8/1.9, with the control re-enabled.

Clipboard: `navigator.clipboard?.writeText(link)`; on success, `say("Link copied")`; on a thrown/missing clipboard, select the link text (`input.select()`) and `say("Copy the link by hand")` — matching Requirement 1.6/1.7 exactly. All colours, spacing and touch targets come from tokens only (`--amber`/`--surface-2`/`--space-*`, the 44×44 px rule for the button), per Requirement 10.

## Data Models

### Migration `migrations/0002_shared_songs.sql`

```sql
-- Shared songs and the counters the abuse limits need. No change to any existing table (R6.4).

CREATE TABLE shared_songs (
  id          TEXT PRIMARY KEY
              CHECK (length(id) = 16 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),
  project_text TEXT NOT NULL CHECK (length(project_text) <= 262144),
  stored_at   INTEGER NOT NULL  -- ms since epoch, deps.now() at store time
);

-- One row per Visitor_Key per hour window. Deleted once its hour has fully passed (R5.7).
CREATE TABLE song_rate_limits (
  visitor_key   TEXT NOT NULL,
  window_start  INTEGER NOT NULL, -- ms since epoch, hourWindowStart(now)
  count         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (visitor_key, window_start)
);

-- One row per UTC day. Deleted once the day has fully passed.
CREATE TABLE song_daily_counts (
  day   TEXT PRIMARY KEY,         -- "YYYY-MM-DD"
  count INTEGER NOT NULL DEFAULT 0
);

-- The salt used to hash a visitor's IP into a Visitor_Key. Exactly one row, created once.
CREATE TABLE song_rate_salt (
  id   INTEGER PRIMARY KEY CHECK (id = 1),
  salt TEXT NOT NULL
);
```

No new binding: the salt and the counters live in `DB` (D1), the only SQL-capable binding the Worker has (`cloudflare.config.ts` keeps exactly `ASSETS`, `AUDIO`, `DB` — Requirement 5.2, checked by `tests/worker/config.test.ts`'s `"has the three bindings by name"` test, which this design does not touch).

**Race-safe salt creation**: on first use, `visitorKeyOf` runs `INSERT OR IGNORE INTO song_rate_salt (id, salt) VALUES (1, ?)` with a freshly generated random salt (`crypto.getRandomValues`, base64url-encoded), then unconditionally `SELECT salt FROM song_rate_salt WHERE id = 1`. Two concurrent first requests both attempt the insert; D1's `PRIMARY KEY` conflict means only one insert lands, and both requests' following `SELECT` reads whichever salt won — so every request after the race uses one consistent salt, and no request ever fails because of the race. The salt is never logged, never returned in a response, and never leaves `song_rate_salt`.

**Visitor_Key**: `Visitor_Key = base64url(SHA-256(salt + ":" + ip))`, truncated to 24 characters for storage compactness (any truncation still gives one Visitor_Key per salt+IP pair deterministically; the hash, not the IP, is what every table and log sees). The IP itself is read from the `CF-Connecting-IP` request header and used only as hash input — it is held in a local variable for the duration of one request and never written to D1, to a response, or to `deps.log` (Requirement 5.1, 9).

**Counter cleanup** (Requirement 5.7): on every `countRequest` call, before writing the new/incremented row, delete rows whose window has fully passed: `DELETE FROM song_rate_limits WHERE window_start < ?` (the start of the current hour) and `DELETE FROM song_daily_counts WHERE day < ?` (today's day key). This piggybacks cleanup onto the same request that would otherwise need to read/write those tables, so no cron or extra job is needed, and a Visitor_Key's row cannot outlive its hour by more than the time until the next POST from anyone.

### `canonicalizeSharedProject` input/output

No new persisted shape — it operates on the existing `ProjectFile` (schema version 5, `src/app/audio/projectSchema.ts`) and returns the same type. `shared_songs.project_text` holds exactly what `serializeProject` writes for the canonicalized `ProjectFile`, so `GET` can hand it straight back through `parseProjectText`.

### Featured_List: `src/app/lib/featuredSongs.ts`

```ts
/** The Listening_Room's curated Song_Ids, in display order. Empty until Nick adds ids (R9.1). */
export const FEATURED_SONG_IDS: readonly string[] = [];
```

This sits beside the existing `src/app/lib/featured.ts` (which already holds `FEATURED_SIDE_IDS` for the shop-floor hero, under the same pattern) and is a plain `.ts` file under `src/app/lib/`. `tests/worker/config.test.ts`'s `"keeps data/catalog out of the app source"` test scans every file under `src/app/**/*` and `index.html` for the literal text `data/catalog` or `launch-catalog` — this file contains neither string, lives outside `data/catalog/`, and holds only an array literal of strings, so it passes that test unmodified and needs no change to it (Requirement 9.2).

## Components and Interfaces — the Song_Page and the Listening_Room

### Choice of implementation: reusing `Table` in a read-only mode

Three options were weighed against Requirement 8.10 (reuse the Séance table's existing loading and playback, or a read-only listening mode of it, while meeting 8.8–8.9):

1. **A second, independent read-only player** that re-implements stem loading, guest-stem loading and song playback from scratch for the Song_Page. Rejected: it duplicates `useTable`, `useGuests`, `createSongPlayer` wiring and the engine-chunk loading discipline (`useTable.ts`'s dynamic `import("../../engine/table.js")`, gated on `cleared && tracks.length > 0`), doubling the surface that must satisfy "no `AudioContext` before Play" and "no storage write before Make your own" — the two hardest guarantees in the spec — in two places instead of one.
2. **Export `Table` from `SeanceTable.tsx` and render it directly on the Song_Page** with a stand-in `Store` that writes nowhere, hiding Arrange-only controls with a prop. Rejected as the primary route: `Table` is a 1600-line component wired for editing (useProject's autosave, useShelf, useBanks, the Program, drag-and-drop, bounce). Suppressing every editing control via props would require a wide `readOnly` prop threaded through most of the file, which is a larger and riskier change to an existing, heavily-tested component than the spec's "keep it small" instruction allows.
3. **A new, small `SongPageTable` component that reuses the same hooks `Table` uses — `useTable`, `useGuests`, `useScenes`'s scene-application path, and `createSongPlayer` — directly, with a project supplied as a fixed value instead of through `useProject`/`useShelf`.** Chosen.

Option 3 satisfies "reuse... instead of a second copy" (Requirement 8.10) at the hook level — the same `useTable.ts`, `useGuests.ts`, `sceneApplier.ts`/`useScenes.ts` scene-landing logic, and `src/app/engine/songPlayer.ts` the Séance table uses — while staying small, because the Song_Page needs none of `useProject`'s autosave/debounce machinery (there is nothing to save), none of `useShelf` (there is no shelf), and none of the Program/Pads/Synth editing UI (Requirement 8.9: "no control that edits the Project").

Concretely:

- `src/app/screens/SongPage/SongPage.tsx` loads the song (`GET /api/songs/<id>`) and the Host_Record and every Guest_Record (`GET /api/records/<id>`, reusing `api.record`), shows the loading/error/ready states per Requirement 8.3–8.6, and on ready renders `SongPageTable`.
- `src/app/screens/SongPage/SongPageTable.tsx` is new and small. It takes the fixed `ProjectFile` and the loaded records, and:
  - builds `lanes` with the existing `lanesOf` (`src/app/lib/seance.ts`), exactly as `Table` does;
  - calls `useTable({ cleared: true, tracks: engineTracks })` — this is the same hook, so stem decoding and the engine-chunk's dynamic import behave identically, and critically **no `AudioContext` is created** by `useTable` itself (`useTable`'s effect only loads the engine chunk and calls `createTable`, which per `tableCore.ts`'s own documented order of events decodes stems with no `AudioContext` and does not call `prime()` — `prime()` only runs from a pointer/key gesture or from `play()`/`playPad()`). This is exactly Requirement 8.8's guarantee, inherited for free from the existing engine, not re-implemented;
  - calls `useGuests({ guests: project.guests, banks: project.banks, table, ready })` unchanged, so guest-stem loading for pads/mix used by the song is identical to the Séance table's;
  - builds one `songPlayer` with `createSongPlayer` exactly as `Table` does (same `table` adapter shape), reading the fixed `project.song`/`project.scenes` from refs instead of from `useProject`'s mutable state — there is no `setScenes`/`setSong` because nothing here is ever edited;
  - on mount, once `table.status === "ready"` and no track is still loading, applies the first Section's Scene with `songPlayer`'s own internal application path the same way `useScenes`'s "first time ready" effect does (`applyScene`/`applyNow` via the `SceneApplier` from `src/app/engine/sceneApplier.ts`) — reused directly, not reimplemented, by calling the same `createSceneApplier` the Séance table's `useScenes` calls, configured with the fixed Project's `laneKinds`;
  - **applies the Project's Mix exactly as the Séance table does (sound parity).** It calls the same `useDesk` hook (`src/app/screens/SeanceTable/useDesk.ts`) that `Table` calls, with `project = { mix: project.mix, setMix: noop }`, `scenes = { keepMixUndo: noop }`, `table` (the `useTable` result), `rows = tracksOf(programCtx)` and `guests = project.guests`. `useDesk` resolves the Mix through `resolveMix(viewMix, ids)` (`mixParams.ts`) with `ids = deskStripsOf(rows, guests)` (`mixTracks.ts`), and its effect hands the result to `table.setDesk(params)`; once the engine is ready it also calls `table.activateDesk()` for a non-default Mix. That one path carries the faders (`level`), `pan`, `mute`, `solo`, the per-strip room `send` and the master `Room` and `master` level. No drag, commit or toggle callback of `useDesk` is wired to any control on the Song_Page, so the two no-op stand-ins are never called; the hook's draft state stays empty and `viewMix` equals the stored Mix. `programCtx` is built by the same code that builds it in `Table` (the `ProgramContext` literal around `SeanceTable.tsx` line 1082, lifted into a small shared function `programContextOf(project, lanes)` in `SeanceTable/programContext.ts` that both `Table` and `SongPageTable` call, so the strip ids cannot differ); the lane Mix inside each Scene (the per-lane mute and solo a Scene stores) is applied by the same `createSceneApplier` path (`applyNow` -> `table.setMix(buildMix(scene))`) already listed above. Nothing in `SongPageTable` computes a gain, pan or send value itself.
  - **Intro and Ending: the Song_Page does what the Séance table does today, and no more.** Checked against the code and `.kiro/specs/song-endings/tasks.md`: song-endings tasks 1 and 2 are done (the pure `songEnds.ts` module, and Project schema 5 with `intro` and `ending`, so a shared Project carries both), but tasks 3 to 6 are not (no `planEnds` call and no `setBarWarp` exist in `tableCore.ts`, `songPlayer.ts` or `Table`; `planEnds` is called nowhere in `src/app/screens` or `src/app/engine` outside tests). The Séance table's live Play song therefore plays no Intro (no count-in, pickup or fade in) and no Ending (no hold, ritardando or fade): it plays the Sections as written with `intro` and `ending` stored but not sounded. `SongPageTable` does the same: it passes no Intro or Ending to `createSongPlayer`, calls no Ends function, and `Table` and `SongPageTable` both read `intro` and `ending` from the Project only to keep them in the canonical text. When song-endings task 6 lands, it adds the Intro and Ending to `createSongPlayer`'s own options and to `tableCore`; because `SongPageTable` builds its player through the same `createSongPlayer` call shape (the shared `songPlayerOptionsOf` below), it picks the behaviour up with a one-line change in that shared function, not a second implementation. Until then this design adds no Intro or Ending code to the Song_Page.
  - **One shared builder for the player's options.** The object `Table` passes to `createSongPlayer` (the `table` adapter, `applyNow`, `getSong`, `getScenes`, `announce`, `voiceLane`) is lifted into `songPlayerOptionsOf(live)` in `SeanceTable/songPlayerOptions.ts`; `Table` and `SongPageTable` both call it, which is what makes the "same functions for the same Project" test below possible. This is the only change to existing Séance-table code this spec asks for besides `programContextOf`, and it moves code without changing behaviour (the existing Séance table tests must pass unchanged).
  - renders only: the heading, performer/year/archive-credit text, a "Why it's free" link per Used_Record (`recordHash(id)`, Requirement 8.6), `TransportBar`'s Play/Stop portion (reusing `TransportBar.tsx` with its editing-only props such as tempo/loop omitted or disabled — `TransportBar` already supports a read-only rendering since it is pure props-in), the `Lanes`/`LaneSurface` display (reused, muted to display-only by simply not wiring `onSolo`/`onMute`/drag handlers — `Lanes.tsx` already takes these as optional-feeling callback props that can be omitted) and "Make your own from this".
  - No `SongShelf`, `Program`, `Pads`, `SynthPanel`, `PadBankPanel`, `MixPanel`, `BounceDialog`, `GuestPicker`, `ChopPanel`, `KeyboardPlay` or `MidiConnect` are imported or rendered — satisfying Requirement 8.9/8.10's "no editing control" exactly, because these components are simply absent from the tree, not present-and-disabled.

**Why no storage write happens before "Make your own from this"**: the write path in the existing code is entirely inside `useProject`'s autosave effect (`store.saveSong`/`store.saveProject`) and `useShelf`'s action callbacks (`addSong`, `createSong`, `commitShelf`). `SongPageTable` calls neither `useProject` nor `useShelf` — it holds the fixed Project in a `useRef`/plain `useState` that is never written back to any `Store`, and it is never constructed with a `Store` at all (no `store` prop is passed, so there is no object in scope capable of calling `localStorage.setItem`). This is a *structural* guarantee, not a flag check: the component literally cannot write, because it never imports or receives anything that writes, until "Make your own from this" explicitly calls `useShelf`'s/`createLocalStore`'s real `addSong`/`createSong` (see below). The only other place `src/app` ever touches `localStorage` is `guideFlag.ts` (the Seance_Guide's one-shot flag) and the patch library (`store.ts`'s `loadPatchLibrary`); `SongPageTable` does not read or write either, since it has no patch editing UI to need the library for (synth parts play back from `project.patches`/`FACTORY_PRESETS` exactly as `resolverFor`/`embeddedMap` already resolve them, read-only).

**"No AudioContext... until Play" across both implementations considered**: this holds under option 3 (chosen) because it already holds for the plain Séance table before any gesture — `room.ensure()` (the only place `new AudioContext(...)` appears in `src/app`) is called solely from `tableCore.ts`'s `prime()`, which `SongPageTable` calls only from the Play button's `onClick` (and from the lane's own `onPointerDownCapture`/`onKeyDownCapture` prime wiring that `Table` already uses — the Song_Page reuses that same capture-priming pattern on its own root element, consistent with Requirement 8.8 reading "until the visitor presses Play" as "until the visitor's first gesture that is meant to start playback", matching the existing Séance table's own behavior for its Play button and lane taps).

### Route wiring: `#/song/<id>`

`src/app/lib/route.ts` gains one more `Route` variant and one more regex, parallel to the existing `RECORD` pattern:

```ts
export type Route =
  | { screen: "floor" }
  | { screen: "record"; id: string }
  | { screen: "seance"; id: string }
  | { screen: "export"; id: string }
  | { screen: "song"; id: string };

const SONG = /^#\/song\/([^/?#]*)$/;
const SONG_ID = /^[A-Za-z0-9_-]{16}$/;

export function parseHash(hash: string): Route {
  const songMatch = SONG.exec(hash);
  if (songMatch !== null) {
    let id: string;
    try { id = decodeURIComponent(songMatch[1] ?? ""); } catch { return { screen: "floor" }; }
    return SONG_ID.test(id) ? { screen: "song", id } : { screen: "floor" };
  }
  // ...existing RECORD handling unchanged...
}

export function songHash(id: string): string {
  return `#/song/${encodeURIComponent(id)}`;
}
```

This matches Requirement 8.1 exactly: a `#/song/<id>` whose `<id>` is not Song_Id-shaped falls through to `{ screen: "floor" }` (any other hash beginning `#/song/` is the shop floor, per the same "anything not well-formed is the floor" rule `RECORD` already follows for `#/record/...`).

`src/app/App.tsx` gains one more `lazyScreen` entry in `routeChunks.ts` (`loadSongPage`) and one more conditional render block, following the exact shape of the existing `record`/`seance`/`export` blocks — a `RouteBoundary`/`Suspense`/`RouteWait` around `<SongPage key={route.id} id={route.id} />`, with `backTo={FLOOR_HASH}` (the Song_Page's "back" always goes to the shop floor, since a shared song has no natural "owning" screen the way a record's export sheet has its Turntable/Séance origin). The Song_Page is not an overlay like the export sheet (it has no "screen it was opened from" to stay mounted under), so it follows the simpler `record`/`seance` pattern, not the `export` overlay pattern. Per Requirement 10.5, `App.tsx`'s existing focus-move effect (`screen.current?.focus(...)` after a route change) already covers this: the Song_Page is just one more value of `baseRoute.screen`/`route.screen` that the effect's `[onRecord, where]`-keyed dependency already distinguishes (a `where` string of `song/<id>` falls out of the same `${baseRoute.screen}/${baseRoute.id}` computation once `song` is added to the `onRecord`-equivalent check — concretely, the existing `onRecord = baseRoute.screen !== "floor"` boolean already generalizes to "song" with no further change, since it only gates whether the shop floor is visible underneath).

### "Make your own from this"

```ts
function makeYourOwn(hostId: string, project: ProjectFile): void {
  const store = createLocalStore();              // the real Store, same as Table uses
  const shelf = store.loadShelf(hostId).shelf;
  const added = addSong(shelf, { name: "A song from the shop", take: null, form: null, bars: barsOf(project.song), editedAt: Date.now() });
  if (!added.ok) { announce("The shelf is full. Delete a song to make room."); return; } // R8.13
  if (store.createSong(added.shelf, added.id, project) === "failed") {
    announce("This browser would not save the song."); return;                          // R8.14
  }
  window.location.hash = seanceHash(hostId);      // R8.12 — #/record/<hostId>/seance, active song = added.id
}
```

This is the exact same `addSong`/`createSong` pair `useShelf.newSong` already calls (Requirement 8.11's "through the existing shelf store" is satisfied by literally calling the same functions, not reimplementing shelf semantics) — `SHELF_CAP` enforcement (Requirement 8.13) is `addSong`'s existing `isFull` check, unchanged. Because `useShelf`'s own `loadShelf` on the destination Séance table re-reads from the same storage key (`shelfKey(hostId)`) that `createSong` just wrote, and `switchSong`/the Séance table's own "most recently active song" read (`shelf.active`, which `addSong` already sets to the new id) makes the newly added song the Active_Song as soon as the Séance table mounts — satisfying "make it the Active_Song" (Requirement 8.11) without the Song_Page needing to pass the song id through the URL or any other channel.

### Listening_Room

`src/app/screens/ShopFloor/ListeningRoom.tsx`, rendered from `ShopFloor.tsx` as one more section (parallel to the existing `arriving`/`crates` sections). It:

- reads `FEATURED_SONG_IDS` from `src/app/lib/featuredSongs.ts`;
- for each id, in list order, issues `GET /api/songs/<id>` then (once the song's `recordId` is known) `GET /api/records/<recordId>`, using the existing `useLoad`-style pattern;
- renders one entry per id whose song **and** Host_Record both load (Requirement 9.5) — an id whose song is refused, or whose Host_Record then fails to load (e.g. withdrawn between storing and viewing), contributes no entry and is silently skipped, matching "no entry for any id that is refused or fails";
- shows the section, its heading and all reserved space only when at least one entry loaded (Requirement 9.4/9.6) — implemented the same way `ShopFloor.tsx` already gates optional sections (`featured === null` renders nothing reserved for the hero's "Tonight" card beyond what's described in `lib/featured.ts`'s phase model): the Listening_Room computes its own `phase: "loading" | "ready" | "none"` and the parent conditionally omits the whole `<section>` (not just its contents) when `phase === "none"`;
- each entry reuses `Sleeve` (`src/app/components/Sleeve.tsx`) exactly as `SleeveCard` on the shop floor does, with the words "Made in the shop from \<Host_Record title\>" (Requirement 9.7) as the entry's caption, and is an `<a href={songHash(songId)}>` (Requirement 9.8) — no button, no delete/edit affordance (Requirement 9.9).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Song_Id is a pure function of Canonical_Text

For any two Canonical_Texts, `songId` gives equal Song_Ids if and only if the Canonical_Texts are equal (byte for byte).

**Validates: Requirements 3.1, 3.2, 3.3**

### Property 2: Song_Id is URL-and-hash-safe

For any Canonical_Text, the Song_Id `songId` produces matches `^[A-Za-z0-9_-]{16}$`.

**Validates: Requirements 3.5**

### Property 3: Canonicalize-then-serialize-then-parse-then-serialize round trip

For any `ProjectFile` accepted by `parseProjectText`, canonicalizing it and serializing the result gives text that `parseProjectText` accepts, and serializing *that* parsed Project again gives back the same text.

**Validates: Requirements 3.4**

### Property 4: Acceptance depends only on every Used_Record being a Cleared_Record

For any Project and any set of Policy decisions for its Used_Records (built from a stand-in Policy and a fixed clock), `POST /api/songs` stores a song and answers 200/201 with a Song_Id if and only if every Used_Record is a Cleared_Record under that Policy and date; otherwise it answers the Refusal and stores nothing.

**Validates: Requirements 2.5, 2.6, 2.7, 2.8, 11.3**

### Property 5: GET re-checks Policy on every request and answers the byte-identical Refusal

For any stored song and any set of Policy decisions for its Used_Records, `GET /api/songs/<id>` answers 200 with the song if and only if every Used_Record is currently a Cleared_Record; otherwise it answers a Refusal that is byte-identical (status, headers and body) to `refusal()`.

**Validates: Requirements 7.2, 7.3, 7.4, 11.4**

### Property 6: Free_Text_Fields always canonicalize to their Neutral_Default, independent of their input text

For any Project, whatever text its Free_Text_Fields hold, `canonicalizeSharedProject` replaces every Free_Text_Field with its Neutral_Default (a value computed only from the Project's non-text content and, for a Guest_Entry, the catalog), and canonicalization never refuses because of Free_Text_Field content.

**Validates: Requirements 4.1, 4.3, 11.5**

### Property 7: Identifier_Fields outside their Identifier_Shape are refused and store nothing; in-shape values pass through unchanged

For any Project, if every Identifier_Field is in its Identifier_Shape, `canonicalizeSharedProject` keeps every Identifier_Field's value unchanged; if any Identifier_Field is outside its Identifier_Shape, the Worker answers 400, names no value, and stores nothing.

**Validates: Requirements 4.2, 4.4, 4.5, 11.5**

### Property 8: Neutral_Default computation is idempotent

For any Project, computing the Neutral_Default of a Free_Text_Field twice (on the same non-text content) gives equal values, regardless of what text the field held beforehand.

**Validates: Requirements 4.11**

### Property 9: A body over the cap is refused with 413 without reading past the cap

For any body larger than 262144 bytes, `POST /api/songs` answers 413 and reads no more than 262144 bytes from the request body.

**Validates: Requirements 2.2, 11.7**

### Property 10: The hourly and daily limits are pure functions of their counters and the clock

For any sequence of counted requests from one Visitor_Key within one UTC hour (under a fixed clock), the 21st and later requests of that hour answer 429 with Retry-After, and requests from a different Visitor_Key or in a different hour are unaffected; for any sequence of requests that would store a new song within one UTC day, the 201st and later such requests answer 429 with Retry-After, while a request for an already-stored song still answers that song's id regardless of the daily count.

**Validates: Requirements 5.3, 5.4, 5.5, 5.6, 5.9, 11.7**

### Property 11: The Song_Page and the Séance table apply the same Mix, Intro and Ending for the same Project

For any Project, `SongPageTable` and `Table` hand the engine the same desk parameters (`resolveMix(project.mix, deskStripsOf(tracksOf(programCtx), project.guests))`, so the same level, pan, mute, solo and send for every strip and the same master and Room) and the same `createSongPlayer` options shape. Whatever Intro and Ending the Séance table sounds for that Project, the Song_Page sounds the same, and while the Séance table sounds none, the Song_Page sounds none.

**Validates: Requirements 8.8, 8.10**

## Error Handling

| Situation | Response | Notes |
|---|---|---|
| `POST /api/songs`, wrong `Content-Type` | 415, plain text | before body is read |
| `POST /api/songs`, Visitor_Key over 20/hour | 429, `Retry-After`, plain text | before body is read (Requirement 5.8) |
| `POST /api/songs`, body > 262144 bytes | 413, plain text | capped read, never buffers more |
| `POST /api/songs`, body fails `parseProjectText` | 400, plain text | same parser/messages the App uses |
| `POST /api/songs`, an Identifier_Field out of shape | 400, plain text naming no value | nothing stored |
| `POST /api/songs`, Canonical_Text > 262144 bytes | 413, plain text | after canonicalization inflates/shrinks text |
| `POST /api/songs`, any Used_Record not Cleared | Refusal (`refusal()`) | nothing stored, no distinction from "unknown" |
| `POST /api/songs`, daily cap reached, new song | 429, `Retry-After`, plain text | an already-stored Canonical_Text still succeeds |
| `POST /api/songs`, D1 or Policy throws | Refusal (outer `dispatch` catch) | same as every other route |
| `GET /api/songs/<id>`, id not Song_Id-shaped | Refusal | |
| `GET /api/songs/<id>`, unknown id | Refusal | |
| `GET /api/songs/<id>`, stored text fails `parseProjectText` | Refusal | e.g. a future schema change |
| `GET /api/songs/<id>`, a Used_Record not Cleared | Refusal | re-checked every request |
| Any other method on `/api/songs` or `/api/songs/<id>` | 405 + `Allow` + `Cache-Control: no-store` | per-path allowed method |
| App: share request network/other failure | "This song can't be shared right now." | Share_Control re-enabled |
| App: share request 429 | "Too many songs have been shared just now. Try again later." | |
| App: clipboard write fails | link stays selected; "Copy the link by hand" | |
| App: Song_Page load failure (song or any record) | "This song isn't available." + link to floor | never names which record or why |
| App: "Make your own from this" at shelf cap | "The shelf is full. Delete a song to make room." | nothing added |
| App: shelf store write fails | "This browser would not save the song." | nothing added |

Nothing here introduces a new error type outside what `response.ts` (`json`, `badRequest`, `methodNotAllowed`, `refusal`) already provides; the 415/413/429 plain-text bodies are small fixed strings built the same way `badRequest` builds its JSON body, kept consistent with "a short plain message" from the requirements.

## Testing Strategy

Property tests use fast-check, minimum 100 iterations, tagged with the design property they check. Unit tests cover the fixed examples (specific status codes, specific headers, the 405 table, the starter/take regression check) that a property test would not naturally phrase.

| File | Covers |
|---|---|
| `tests/app/audio/sharedProject.test.ts` | Unit examples: one Patch/Scene/Bank/Pad/Guest Neutral_Default each; one in-shape and one out-of-shape value per Identifier_Field |
| `tests/app/P120-canonicalize-neutral-default.property.test.ts` | Property 6 |
| `tests/app/P121-canonicalize-identifier-shape.property.test.ts` | Property 7 |
| `tests/app/P122-canonicalize-idempotent.property.test.ts` | Property 8 |
| `tests/app/P123-song-id-stable.property.test.ts` | Property 1, Property 2 |
| `tests/app/P124-canonicalize-round-trip.property.test.ts` | Property 3 |
| `tests/worker/songs.test.ts` | Unit: stored (201), repeated (200, no new row), wrong content type (415), bad Project (400), uncleared Used_Record (Refusal), withdrawn record after store (Refusal on next GET), caching headers, 304, the 405 table for `/api/songs` and `/api/songs/<id>`, and that `/api/crates`, `/api/records/...` and `/api/nothing` still answer 405 to POST (Requirement 11.8) |
| `tests/worker/songsLimits.test.ts` | Unit: fixed-clock 21st-request-in-hour and 201st-new-song-in-day cases; counter cleanup; salt race (two concurrent first requests) |
| `tests/worker/P125-songs-policy-gate.property.test.ts` | Property 4 |
| `tests/worker/P126-songs-get-policy-gate.property.test.ts` | Property 5 |
| `tests/worker/P127-songs-size-cap.property.test.ts` | Property 9 |
| `tests/worker/P128-songs-rate-limits.property.test.ts` | Property 10 |
| `tests/worker/songs-no-pii.test.ts` | Requirement 11.9: a captured request/log line and every table hold no IP address |
| `tests/app/audio/starterSongsShareable.test.ts` | Requirement 11.6: songs built by "Summon a starter" and "Write another take" on a few records, with and without embedded user patches and guest stems, canonicalize unchanged and are accepted |
| `tests/app/lib/route.test.ts` (extended) | `#/song/<id>` parsing, including malformed ids falling back to the floor |
| `tests/app/components/ShareControl.test.tsx` | Request body is the Project only (no name, no shelf data); disabled-while-sending; 429 and generic failure text; clipboard success/failure text |
| `tests/app/components/ListeningRoom.test.tsx` | Requirement 11.10: renders nothing when `FEATURED_SONG_IDS` is empty; renders nothing when every id fails to load |
| `tests/app/P129-song-page-sound-parity.property.test.ts` | Property 11: for generated Projects (random Mix strips, guests, scenes, intro and ending), `programContextOf`, `deskStripsOf`, `resolveMix` and `songPlayerOptionsOf` give equal results whether called for `Table` or for `SongPageTable`; with a spy `table`, the `setDesk` argument and the `createSongPlayer` options received from rendering each component for the same Project are deeply equal, and neither passes an Intro or Ending until song-endings task 6 lands |
| `tests/app/screens/SongPageParity.test.tsx` | Example: render `SongPageTable` and `Table` over a fake engine with the same Project (a non-default Mix with a muted, a soloed and a room-sent strip); both call `table.setDesk` with equal params, and the no-op `setMix` and `keepMixUndo` handed to `useDesk` are never called |
| `tests/app/screens/SongPage.test.tsx` | Loading/error/ready text; no `AudioContext` constructed before Play (a spy on the global); no `localStorage.setItem` call before "Make your own from this"; "Make your own from this" at and below `SHELF_CAP` |
| `tests/app/build/colour-literals.test.ts`, token/layout checks (existing, extended by inclusion) | Requirement 10.1–10.3, 10.8 for the new files, via the existing scanning tests picking up the new paths automatically |

`npm test` and `npm run typecheck` must pass with `tests/worker/config.test.ts` unchanged, and with no file changed under `src/rights/` or `tests/rights/` (Requirement 11.13) — this design touches neither.

## Notes and risks

- **Parser is wider than the App's output (already flagged by the requirements research).** `parseProjectText` accepts Identifier_Fields far more permissively than anything the App generates (e.g. any 1–64 character patch id, any text lane key). This design's Identifier_Shape check in `canonicalizeSharedProject` is the only place that narrows this for shared songs; a hand-built request that is valid per `parseProjectText` but outside the Identifier_Shape is refused with 400 at share time, never reaches storage, and this gap is independent of (and does not change) the parser itself. If a future feature needs the parser's full permissiveness for some other purpose, this check would need revisiting — it is deliberately scoped to song-sharing only.
- **Two canonicalization passes (App then Worker) for the same field for a Draft that was never touched.** Because the App's own pre-POST call always passes `guestCatalog: () => null`, a Guest_Entry's title/artist that was already the catalog's own value for a benign client crosses the network unchanged from whatever the Project held — meaning for an honest client, the title/artist a hand-made request *could* forge is exactly what the Worker's second pass unconditionally overwrites anyway. There is no reliance on the App's own canonicalization for the security guarantee; it exists only to shrink what crosses the network for a cooperative client, as noted in Components and Interfaces.
- **Clock-skew between the 60-second `Cache-Control` and the Policy re-check.** A CDN or browser cache can serve a stale 200 for up to 60 seconds after a Used_Record is withdrawn; Requirement 7.7 only requires the *Worker's own* next-reached request to refuse, which this design satisfies, but a cached intermediate response is explicitly out of the Worker's control and out of this spec's scope (no `cache-control: must-revalidate` is added beyond what's specified, since the requirement only bounds `max-age`, not revalidation behavior).
- **`SongPageTable` is new code, not literally the same component as `Table`.** The design reuses the same hooks (`useTable`, `useGuests`, `createSongPlayer`, `createSceneApplier`) rather than rendering `Table` itself with props suppressed, per the "evaluate the options... pick the simplest safe one" instruction. This is a judgment call favoring a smaller, easier-to-audit-for-read-only-ness component over maximal code reuse of `Table`'s 1600 lines; if future maintenance pulls `Table`'s editing surface and its read-only surface further apart, the two could drift, which is the main cost of this choice against option 2.
