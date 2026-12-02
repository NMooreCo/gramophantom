# Implementation Plan: Song Sharing

## Overview

The work is ordered in four parts so it can stop early and still ship something useful:

- **Part A, Worker side:** migration `0002`, the pure modules (`sharedProject.ts`, `songLimits.ts`), `POST /api/songs` and `GET /api/songs/<id>`, and their tests.
- **Part B, Share_Control:** the `client.ts` additions, `ShareControl.tsx`, and wiring in Arrange next to the Song_Shelf.
- **Part C, Song_Page:** route parsing, `SongPage`, `SongPageTable` (Mix parity, no Intro or Ending beyond what `Table` sounds today), and the two behaviour-preserving lifts out of `Table`.
- **Part D, Listening_Room:** `featuredSongs.ts` (empty), and a shop-floor section that hides when empty or when nothing loads.

The language is TypeScript (strict) for the Worker and App, tested with Vitest and fast-check. Every command must run in PowerShell 7 (for example `npx vitest --run tests/worker/songs.test.ts`; never a watch mode).

Rules that apply to every task:

- Nothing under `src/rights/` or `tests/rights/` may change. Do not edit, move or add files there.
- `tests/worker/config.test.ts` must stay unchanged and passing. Do not edit `cloudflare.config.ts`, add a binding, or add any Wrangler file.
- No new runtime dependency. No colour literal in any new style: tokens from `src/app/styles/tokens.css` only.
- Add no scope beyond `design.md`. Property tests are named by design property number (Property N) and use the design's file names (`P120` to `P129`).

## Tasks

### Part A: Worker side

- [x] 1. Add the shared-songs migration
  - [x] 1.1 Create `migrations/0002_shared_songs.sql` and its test
    - Create the tables `shared_songs` (Song_Id CHECK on length 16 and alphabet, Canonical_Text CHECK on 262144 bytes, `stored_at`), `song_rate_limits`, `song_daily_counts` and `song_rate_salt` exactly as in the design's Data Models section.
    - Change no existing table, index or row. Do not edit `0001_catalog.sql`.
    - Add `tests/worker/songsMigration.test.ts`: after `tests/worker/apply-migrations.ts` runs, the four new tables exist; an id of the wrong length or with a character outside `A-Z a-z 0-9 - _` is rejected by the CHECK; a text over 262144 bytes is rejected; the existing catalog tables are unchanged.
    - Run: `npx vitest --run tests/worker/songsMigration.test.ts`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

- [x] 2. Build the pure shared module `src/app/audio/sharedProject.ts`
  - [x] 2.1 Types, Identifier_Shape check and `songId`
    - Create `src/app/audio/sharedProject.ts` with `IdentifierField`, `IdentifierRefusal`, `CanonicalizeResult`, `GuestCatalogLookup`, `SONG_ID_PATTERN` and `songId(canonicalText)` (first 16 base64url characters of the SHA-256 of the UTF-8 bytes, using Web Crypto).
    - Add the Identifier_Shape check for patch ids (a `FACTORY_PRESETS` id or `/^user-[1-9][0-9]*$/`) and for the Lane_Kind shape (scene lane keys, phrase kinds, pad slice lanes; `instrument-<name>` with the name 1 to 40 characters). Reuse `FACTORY_PRESETS`; do not touch `projectSchema.ts`.
    - The module is pure: no I/O, no clock, no `AudioContext`, and no import from `src/worker/`, `src/catalog/` or `src/rights/`.
    - Create `tests/app/audio/sharedProject.test.ts` with one in-shape and one out-of-shape example per Identifier_Field, a `songId` example, and a check that the refusal names no value.
    - Run: `npx vitest --run tests/app/audio/sharedProject.test.ts`
    - _Requirements: 3.1, 3.5, 4.2, 4.4, 4.5, 4.6_

  - [x] 2.2 `canonicalizeSharedProject` and the Neutral_Defaults
    - In the same file, implement `canonicalizeSharedProject(project, guestCatalog)`: run the Identifier_Shape check first, then replace every Free_Text_Field with its Neutral_Default: Patch name `"<ENGINE_NAMES[engine]> <ordinal>"`, Scene name `SCENE_LETTERS[index]` (the letter, not the starters' section names), Pad_Bank name `Bank <letter>`, filled Pad label `sliceLabel(pad.slice)`, Guest_Entry title and artist from `guestCatalog` (left as sent when the lookup answers `null`).
    - Never throw, and never refuse because of Free_Text_Field text.
    - Extend `tests/app/audio/sharedProject.test.ts` with one Neutral_Default example each for a Patch, Scene, Bank, Pad and Guest_Entry, a check that no Project name field is changed except through its default, and a check that applying the function twice gives equal output.
    - Run: `npx vitest --run tests/app/audio/sharedProject.test.ts`
    - _Requirements: 4.1, 4.3, 4.7, 4.8, 4.9, 4.11_

  - [x] 2.3 Starter songs pass the check unchanged
    - Add `tests/app/audio/starterSongsShareable.test.ts`. Build songs with "Summon a starter" and "Write another take" on a few records, with and without embedded user patches and guest stems, using the existing starter builders.
    - Assert that every Identifier_Field passes `canonicalizeSharedProject` unchanged (the Identifier_Fields keep their values, only Free_Text_Fields may change) and that `parseProjectText` accepts the serialized result.
    - Run: `npx vitest --run tests/app/audio/starterSongsShareable.test.ts`
    - _Requirements: 11.6, 4.5_

  - [x]* 2.4 Write property test for Free_Text_Fields (Property 6)
    - Create `tests/app/P120-canonicalize-neutral-default.property.test.ts`.
    - **Property 6: Free_Text_Fields always canonicalize to their Neutral_Default, independent of their input text**
    - **Validates: Requirements 4.1, 4.3, 11.5**

  - [x]* 2.5 Write property test for Identifier_Fields (Property 7)
    - Create `tests/app/P121-canonicalize-identifier-shape.property.test.ts`.
    - **Property 7: Identifier_Fields outside their Identifier_Shape are refused and store nothing; in-shape values pass through unchanged**
    - **Validates: Requirements 4.2, 4.4, 4.5, 11.5**

  - [x]* 2.6 Write property test for idempotence (Property 8)
    - Create `tests/app/P122-canonicalize-idempotent.property.test.ts`.
    - **Property 8: Neutral_Default computation is idempotent**
    - **Validates: Requirements 4.11**

  - [x]* 2.7 Write property test for the Song_Id (Properties 1 and 2)
    - Create `tests/app/P123-song-id-stable.property.test.ts`.
    - **Property 1: Song_Id is a pure function of Canonical_Text**
    - **Property 2: Song_Id is URL-and-hash-safe**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.5, 11.1**

  - [x]* 2.8 Write property test for the round trip (Property 3)
    - Create `tests/app/P124-canonicalize-round-trip.property.test.ts`.
    - **Property 3: Canonicalize-then-serialize-then-parse-then-serialize round trip**
    - **Validates: Requirements 3.4, 11.2**

- [x] 3. Build the pure limits module
  - [x] 3.1 Create `src/worker/routes/songLimits.ts` and its unit tests
    - Implement `hourWindowStart`, `hourlyLimitExceeded` (20 allowed, the 21st refused), `dayKeyOf`, `dailyCapExceeded` (200 per UTC day), `secondsUntilHourEnd` and `secondsUntilDayEnd`, all pure functions of counters and a `now` value.
    - Create `tests/worker/songLimitsPure.test.ts` with fixed-clock cases: the 20th and 21st request, the 200th and 201st new song, hour and day boundaries, and a `Retry-After` value that is always at least 1.
    - Run: `npx vitest --run tests/worker/songLimitsPure.test.ts`
    - _Requirements: 5.4, 5.6, 5.9_

- [x] 4. Build the Songs_API routes
  - [x] 4.1 D1 helpers in `src/worker/routes/songs.ts`
    - Create `src/worker/routes/songs.ts` with the impure helpers only: `visitorKeyOf` (salted SHA-256 of `CF-Connecting-IP`, first 24 base64url characters, race-safe `INSERT OR IGNORE` of the salt then `SELECT`), `countRequest` (cleanup of passed windows, then an UPSERT, deciding with the pure functions), `dailyCapReached`, and `readCapped(body, 262144)`.
    - The IP lives in a local variable only. It is never written to D1, a response or `deps.log`.
    - Create `tests/worker/songsLimits.test.ts`: fixed-clock 21st request of one Visitor_Key in one hour; a different Visitor_Key and a different hour are unaffected; old counter rows are deleted; two concurrent first requests end with one salt and no failure; `readCapped` stops reading past the cap.
    - Run: `npx vitest --run tests/worker/songsLimits.test.ts`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.7, 5.8, 5.9, 2.2_

  - [x] 4.2 `POST /api/songs` and the `handleApi` wiring
    - In `songs.ts` add `handleSongs` and `postSong` with the design's order of checks: content type (415), count the request (429 with `Retry-After`, body not read), capped read (413), `parseProjectText` (400), `canonicalizeSharedProject` with a catalog-backed `guestCatalog` (400 on an Identifier_Field refusal, naming no value), Canonical_Text size (413), the Policy check of every Used_Record through `lookupSide` and `decideRecordPage` exactly as `record()` does (Refusal, nothing stored), `songId`, an existing row (200, no new row, no cap check), the daily cap (429), `INSERT OR IGNORE` (201 with `{ id }`).
    - In `src/worker/routes/api.ts` add the `songs` case and change the top method guard to `if (resource !== "songs" && request.method !== "GET")`. Answer other methods on `/api/songs` with 405, `Allow: POST` and `Cache-Control: no-store`, and every other method on `/api/songs/<id>` with 405 and `Allow: GET`. Leave `router.ts`, `index.ts` and `deps.ts` unchanged.
    - Create `tests/worker/songs.test.ts` (POST part): stored (201), repeated (200, no new row), wrong content type (415), bad Project (400), uncleared Used_Record (Refusal, nothing stored), D1 or Policy throwing (Refusal), a body of typed text in Free_Text_Fields (stored with defaults, not refused), an out-of-shape Identifier_Field (400), the 405 table for `/api/songs`, and the existing `/api/crates`, `/api/records/...` and `/api/nothing` still answering 405 with `Allow: GET` to POST, PUT, PATCH, DELETE, HEAD and OPTIONS.
    - Run: `npx vitest --run tests/worker/songs.test.ts tests/worker/api.test.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 2.12, 2.13, 4.1, 4.3, 4.4, 4.8, 5.3, 5.4, 5.5, 5.6, 5.8, 11.8_

  - [x] 4.3 `GET /api/songs/<id>`
    - In `songs.ts` add `getSong`: Song_Id shape check, row lookup, `parseProjectText` of the stored text, the Policy re-check of every Used_Record on every request, then 200 `{ id, project }` with `Cache-Control: public, max-age=60` and an `ETag` that is a function of the Song_Id alone, or 304 when `If-None-Match` matches and every Used_Record is still cleared. Every failure is the exact `refusal()`.
    - Extend `tests/worker/songs.test.ts` (GET part): 200 with caching headers, 304, an unknown id, a malformed id, stored text that no longer parses, a record withdrawn after the song was stored (Refusal on the next request, including one carrying a matching `If-None-Match`), and byte-identity with `refusal()` using `expectRefusal`.
    - Run: `npx vitest --run tests/worker/songs.test.ts`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 2.10, 11.8_

  - [x] 4.4 No IP address or Project text in logs or tables
    - Create `tests/worker/songs-no-pii.test.ts`: send POST requests with a known `CF-Connecting-IP` and a recognisable text, capture every log line from `deps.log` and every response, and dump every table; assert that none holds the IP or the Project text, and that `shared_songs` holds the Canonical_Text and not the raw body.
    - Run: `npx vitest --run tests/worker/songs-no-pii.test.ts`
    - _Requirements: 2.7, 2.12, 5.1, 11.9_

  - [x] 4.5 Starter songs are accepted by the Worker
    - Extend `tests/app/audio/starterSongsShareable.test.ts` (from 2.3) to POST each starter-built and take-built song to the Worker test harness with a stand-in Policy that clears the records, and assert 201 and that a GET returns a Project equal to the Canonical_Text parse.
    - Run: `npx vitest --run tests/app/audio/starterSongsShareable.test.ts`
    - _Requirements: 11.6_

  - [x]* 4.6 Write property test for the POST Policy gate (Property 4)
    - Create `tests/worker/P125-songs-policy-gate.property.test.ts` with a stand-in Policy and a fixed clock.
    - **Property 4: Acceptance depends only on every Used_Record being a Cleared_Record**
    - **Validates: Requirements 2.5, 2.6, 2.7, 2.8, 11.3**

  - [x]* 4.7 Write property test for the GET Policy gate (Property 5)
    - Create `tests/worker/P126-songs-get-policy-gate.property.test.ts` using `expectRefusal` for byte-identity.
    - **Property 5: GET re-checks Policy on every request and answers the byte-identical Refusal**
    - **Validates: Requirements 7.2, 7.3, 7.4, 11.4**

  - [x]* 4.8 Write property test for the size cap (Property 9)
    - Create `tests/worker/P127-songs-size-cap.property.test.ts`, counting the bytes actually read from a streamed body.
    - **Property 9: A body over the cap is refused with 413 without reading past the cap**
    - **Validates: Requirements 2.2, 11.7**

  - [x]* 4.9 Write property test for the rate limits (Property 10)
    - Create `tests/worker/P128-songs-rate-limits.property.test.ts` under a fixed clock.
    - **Property 10: The hourly and daily limits are pure functions of their counters and the clock**
    - **Validates: Requirements 5.3, 5.4, 5.5, 5.6, 5.9, 11.7**

  - [x] 4.10 Config and rights guard
    - Run `npx vitest --run tests/worker/config.test.ts` and confirm it passes without any edit to it (three bindings `ASSETS`, `AUDIO`, `DB`, the run-first paths, the single cron trigger).
    - Run `git status --short -- src/rights tests/rights cloudflare.config.ts` and confirm it prints nothing. Reminder: nothing under `src/rights` or `tests/rights` may change, and `cloudflare.config.ts` stays as it is.
    - _Requirements: 5.2, 11.13_

- [x] 5. Checkpoint A: the API works
  - Run `npm test` and `npm run typecheck`. Ensure all tests pass, ask the user if questions arise.
  - **What can ship if work stops here:** the Songs_API. `POST /api/songs` and `GET /api/songs/<id>` work with the Policy gate, canonicalization and abuse limits, and can be called by hand. There is no link in the interface yet.

### Part B: Share_Control

- [x] 6. Let makers create links
  - [x] 6.1 Add `shareSong` and `sharedSong` to `src/app/api/client.ts`
    - Add `ShareResult`, `shareSong(projectText, signal?)` (POST, `content-type: application/json`, body is the text only) and `sharedSong(id, signal?)` to `Api` and `createApi`, using the file's existing `run` and `getJson` helpers. A 429 stays distinguishable through `ApiError`'s status. Change no existing member.
    - Extend the existing client tests (or create `tests/app/api/client.songs.test.ts`): the request method, header and body; a 429 error carries status 429; `sharedSong` hits `/api/songs/<id>`.
    - Run: `npx vitest --run tests/app/api`
    - _Requirements: 1.2, 1.3, 1.8, 1.9_

  - [x] 6.2 Create `src/app/screens/SeanceTable/ShareControl.tsx`
    - Props: a `projectText` getter (the current Project run through `canonicalizeSharedProject(project, () => null)` and `serializeProject`), `api.shareSong` and the Live_Region announcer. Show "Share this song"; while sending, disable it and show "Sending…" as text; on success show `https://gramophantom.com/#/song/<id>` as selectable text next to a Copy button; Copy writes to the clipboard and announces "Link copied", or on failure selects the link and says "Copy the link by hand"; 429 says "Too many songs have been shared just now. Try again later."; any other failure says "This song can't be shared right now." and re-enables the control.
    - Styles use tokens only; button and Copy are at least 44 by 44 px with a visible focus.
    - Create `tests/app/components/ShareControl.test.tsx`: the request body is the Project only (no shelf name, no Shelf_Index, no storage value); disabled and "Sending…" while in flight; each failure text; clipboard success and failure text.
    - Run: `npx vitest --run tests/app/components/ShareControl.test.tsx`
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 4.7, 10.1, 10.2, 10.4, 10.6, 11.11_

  - [x] 6.3 Wire `ShareControl` into Arrange
    - In `SeanceTable.tsx`, render `ShareControl` as a sibling right after `<SongShelf ... />` inside the `st-arrange` block (Arrange mode only). Pass it the current Project getter and the existing `api` and announcer. Change nothing else in that file.
    - Add a test (extend the existing SeanceTable test or `tests/app/components/ShareControl.test.tsx`) that the control shows in Arrange and not in other modes.
    - Run: `npx vitest --run tests/app`
    - _Requirements: 1.1, 10.1, 10.2, 10.4_

- [x] 7. Checkpoint B: makers can create links
  - Run `npm test` and `npm run typecheck`. Ensure all tests pass, ask the user if questions arise.
  - **What can ship if work stops here:** Parts A and B. A maker can press "Share this song" in Arrange and get a copyable link. The link has no page to open yet, so ship it only if the Song_Page follows shortly.

### Part C: Song_Page

- [x] 8. Build the Song_Page
  - [x] 8.1 Route parsing in `src/app/lib/route.ts`
    - Add the `{ screen: "song"; id }` variant, the `SONG` and `SONG_ID` patterns and `songHash(id)`, as in the design. A `#/song/...` hash whose id is not Song_Id-shaped, or whose percent-decoding fails, is the shop floor. Leave the existing record handling unchanged.
    - Extend `tests/app/lib/route.test.ts`: a valid id, an id of the wrong length, a bad character, an encoded id, a malformed escape, a trailing slash, and the existing record routes unchanged.
    - Run: `npx vitest --run tests/app/lib/route.test.ts`
    - _Requirements: 8.1, 11.11_

  - [x] 8.2 Lift `programContextOf` out of `Table` (behaviour-preserving)
    - Move the `ProgramContext` literal that `Table` builds around `SeanceTable.tsx` line 1082 into `programContextOf(project, lanes)` in `src/app/screens/SeanceTable/programContext.ts`, and call it from `Table`. Change no behaviour and no other code.
    - Add `tests/app/screens/programContext.test.ts` checking the function returns the same context the old literal produced for a sample Project.
    - Run: `npx vitest --run tests/app/screens` and confirm every existing Séance table test passes unchanged.
    - _Requirements: 8.10_

  - [x] 8.3 Lift `songPlayerOptionsOf` out of `Table` (behaviour-preserving)
    - Move the object `Table` passes to `createSongPlayer` (the `table` adapter, `applyNow`, `getSong`, `getScenes`, `announce`, `voiceLane`) into `songPlayerOptionsOf(live)` in `src/app/screens/SeanceTable/songPlayerOptions.ts`, and call it from `Table`. Pass no Intro or Ending (they are not sounded today). Change no behaviour.
    - Add `tests/app/screens/songPlayerOptions.test.ts` checking the returned option keys and that no Intro or Ending is passed.
    - Run: `npx vitest --run tests/app/screens` and confirm every existing Séance table test passes unchanged.
    - _Requirements: 8.7, 8.10_

  - [x] 8.4 Create `src/app/screens/SongPage/SongPageTable.tsx`
    - Take a fixed `ProjectFile` and the loaded records. Reuse `lanesOf`, `useTable({ cleared: true, tracks })`, `useGuests`, `createSceneApplier` (apply the first Section's Scene once the table is ready) and `createSongPlayer(songPlayerOptionsOf(...))`.
    - Mix parity: call `useDesk` with `project = { mix, setMix: noop }`, `scenes = { keepMixUndo: noop }`, `rows = tracksOf(programContextOf(project, lanes))` and `guests = project.guests`. Wire no drag, commit or toggle callback of `useDesk` to any control. Compute no gain, pan or send value in this component.
    - Intro and Ending: pass none to the player and call no Ends function, exactly as `Table` does today. Read `intro` and `ending` from the Project only to keep them in the text.
    - Render only: Play and Stop (reusing `TransportBar` without its editing props), display-only `Lanes`, and the passed-in children. Do not import or render `SongShelf`, `Program`, `Pads`, `SynthPanel`, `PadBankPanel`, `MixPanel`, `BounceDialog`, `GuestPicker`, `ChopPanel`, `KeyboardPlay` or `MidiConnect`. Do not call `useProject` or `useShelf`, and do not receive a `Store`.
    - Create no `AudioContext` before the first Play gesture, reusing the same capture-priming pattern as `Table`.
    - Styles use tokens only; Play and Stop are at least 44 by 44 px.
    - Run: `npx vitest --run tests/app/screens` and `npm run typecheck`
    - _Requirements: 8.7, 8.8, 8.9, 8.10, 10.1, 10.2, 10.4_

  - [x] 8.5 Create `src/app/screens/SongPage/SongPage.tsx`
    - Load `api.sharedSong(id)`, parse the body with `parseProjectText`, then load the Host_Record and each Guest_Record with `api.record`. While loading show a loading sentence. If the song or any record is refused or fails, say "This song isn't available." with a link to the shop floor and name no record or reason. Announce statuses in the Live_Region as text.
    - On ready show "A song from <Host_Record title>", the Host_Record's performers and year, the archive credit and link from the Host_Record's response, a "Why it's free" link (`recordHash(id)`) for the Host_Record and every Guest_Record, and `SongPageTable`. Show no name for the song, no photo and no label name or logo.
    - Add "Make your own from this": load the Host_Record's shelf, `addSong` with the fixed name "A song from the shop", then the store's `createSong`; at `SHELF_CAP` say "The shelf is full. Delete a song to make room."; if the store cannot write say "This browser would not save the song."; on success go to `seanceHash(hostId)`. Nothing is written before this button is activated.
    - Create `tests/app/screens/SongPage.test.tsx`: loading, error and ready text; no `AudioContext` constructed before Play (spy on the global); no `localStorage.setItem` before "Make your own from this"; "Make your own from this" below the cap, at the cap, and with a failing store; the Active_Song is the new song.
    - Run: `npx vitest --run tests/app/screens/SongPage.test.tsx`
    - _Requirements: 4.9, 4.10, 8.2, 8.3, 8.4, 8.5, 8.6, 8.8, 8.9, 8.11, 8.12, 8.13, 8.14, 10.1, 10.2, 10.3, 10.6, 10.7, 10.8, 11.11_

  - [x] 8.6 Wire the route in `App.tsx` and `routeChunks.ts`
    - Add `loadSongPage` to `routeChunks.ts` and one more `RouteBoundary`/`Suspense`/`RouteWait` block in `App.tsx` rendering `<SongPage key={route.id} id={route.id} />` with `backTo` the shop floor, following the `record` and `seance` blocks. Confirm the existing focus-move effect covers it.
    - Add a test (extend the existing App route test) that `#/song/<valid id>` shows the Song_Page, gets focus, and a malformed id shows the shop floor.
    - Run: `npx vitest --run tests/app`
    - _Requirements: 8.1, 10.5_

  - [ ]* 8.7 Write property test for sound parity (Property 11)
    - Create `tests/app/P129-song-page-sound-parity.property.test.ts`. For generated Projects (random Mix strips, guests, scenes, intro and ending), `programContextOf`, `deskStripsOf`, `resolveMix` and `songPlayerOptionsOf` give equal results for `Table` and `SongPageTable`, and neither passes an Intro or Ending.
    - **Property 11: The Song_Page and the Séance table apply the same Mix, Intro and Ending for the same Project**
    - **Validates: Requirements 8.8, 8.10**

  - [x] 8.8 Parity example test
    - Create `tests/app/screens/SongPageParity.test.tsx`: render `SongPageTable` and `Table` over a fake engine with the same Project (a non-default Mix with a muted, a soloed and a room-sent strip). Both call `table.setDesk` with equal params, and the no-op `setMix` and `keepMixUndo` handed to `useDesk` are never called.
    - Run: `npx vitest --run tests/app/screens/SongPageParity.test.tsx`
    - _Requirements: 8.10_

- [x] 9. Checkpoint C: links can be opened and played
  - Run `npm test` and `npm run typecheck`. Ensure all tests pass, ask the user if questions arise.
  - **What can ship if work stops here:** Parts A to C, the full share loop. A maker creates a link, anyone opens `#/song/<id>`, presses Play to hear it, sees "Why it's free" for each record, and can copy the song to their own shelf. The shop floor has no Listening_Room yet.

### Part D: Listening_Room

- [ ] 10. Build the Listening_Room
  - [ ] 10.1 Create `src/app/lib/featuredSongs.ts`
    - Export `FEATURED_SONG_IDS: readonly string[] = []`, at most 8 ids, with a comment that Nick adds the ids. The file holds neither `data/catalog` nor `launch-catalog` and lives under `src/app/lib/` beside `featured.ts`.
    - Add `tests/app/lib/featuredSongs.test.ts`: the list is empty at first, has at most 8 entries, and every entry (if any) matches `SONG_ID_PATTERN`.
    - Run: `npx vitest --run tests/app/lib/featuredSongs.test.ts tests/worker/config.test.ts` and confirm `config.test.ts` still passes unedited.
    - _Requirements: 9.1, 9.2_

  - [ ] 10.2 Create `src/app/screens/ShopFloor/ListeningRoom.tsx`
    - Read `FEATURED_SONG_IDS` and, per id in list order, call `api.sharedSong(id)` then `api.record(recordId)`. Keep an entry only when both load; skip refused or failed ids silently. Compute a phase `loading`, `ready` or `none`.
    - Each entry reuses `Sleeve` as `SleeveCard` does, shows "Made in the shop from <Host_Record title>", and is an `<a href={songHash(id)}>`. No edit or delete control.
    - Render nothing (no section, heading or reserved space) when the list is empty or no entry loaded. Styles use tokens only; entries are at least 44 px high and keyboard-focusable; no horizontal scroll at 360, 768 and 1280 px; reduced motion is a fade of at most `--dur-fade`.
    - Create `tests/app/components/ListeningRoom.test.tsx`: **the Listening_Room hides when empty** (empty `FEATURED_SONG_IDS` renders nothing and issues no request); it renders nothing when every id fails to load; it shows only entries whose song and record both load, in list order; each entry links to `#/song/<id>`.
    - Run: `npx vitest --run tests/app/components/ListeningRoom.test.tsx`
    - _Requirements: 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 10.1, 10.2, 10.3, 10.4, 10.7, 10.8, 11.10_

  - [ ] 10.3 Wire the section into `ShopFloor.tsx`
    - Render `ListeningRoom` as one more section, parallel to the existing sections, and omit the whole `<section>` when its phase is `none`. Change no other shop-floor behaviour.
    - Add a shop-floor test that, with the empty list, the page has no Listening_Room heading or placeholder and the existing sections are unchanged.
    - Run: `npx vitest --run tests/app`
    - _Requirements: 9.3, 9.4, 9.6, 10.3_

- [ ] 11. Checkpoint D: the shop floor can feature songs
  - Run `npm test` and `npm run typecheck`. Ensure all tests pass, ask the user if questions arise.
  - **What can ship if work stops here:** all four parts. The Listening_Room stays hidden until Nick adds Song_Ids to `featuredSongs.ts`.

- [ ] 12. Final checkpoint: whole project passes
  - Run `npm test` and `npm run typecheck`. Both must pass, with `tests/worker/config.test.ts` unchanged and passing, and with `git status --short -- src/rights tests/rights` printing nothing. Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 11.12, 11.13_

## Notes

- Tasks marked with `*` are optional property tests and can be skipped for a faster MVP. The unit and example tests inside the other tasks cover the same requirements by example.
- Each task references requirement numbers for traceability. Property numbers are the design's Property 1 to 11, and the file names `P120` to `P129` are the design's.
- The two lifts out of `Table` (8.2 and 8.3) must not change behaviour: every existing Séance table test must pass unchanged.
- Nothing under `src/rights/` or `tests/rights/` changes in any task, and `tests/worker/config.test.ts` is never edited.
- Requirement 11.12 (colour, spacing and touch-target rules) is covered by the existing token and layout scanning tests, which pick up new files automatically; each UI task keeps to tokens so they pass.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "3.1"] },
    { "id": 1, "tasks": ["2.2", "2.7"] },
    { "id": 2, "tasks": ["2.3", "2.4", "2.5", "2.6", "2.8"] },
    { "id": 3, "tasks": ["4.1"] },
    { "id": 4, "tasks": ["4.2"] },
    { "id": 5, "tasks": ["4.3"] },
    { "id": 6, "tasks": ["4.4", "4.5", "4.6", "4.7", "4.8", "4.9", "4.10"] },
    { "id": 7, "tasks": ["6.1"] },
    { "id": 8, "tasks": ["6.2"] },
    { "id": 9, "tasks": ["6.3"] },
    { "id": 10, "tasks": ["8.1", "8.2"] },
    { "id": 11, "tasks": ["8.3"] },
    { "id": 12, "tasks": ["8.4"] },
    { "id": 13, "tasks": ["8.5", "8.7", "8.8"] },
    { "id": 14, "tasks": ["8.6"] },
    { "id": 15, "tasks": ["10.1"] },
    { "id": 16, "tasks": ["10.2"] },
    { "id": 17, "tasks": ["10.3"] }
  ]
}
```
