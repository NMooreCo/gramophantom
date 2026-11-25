# Implementation Plan: Guest Spirits

## Overview

Guest Spirits lets a Pad play a stem from another cleared record. The work goes bottom-up: pure modules in `src/app/audio/`, the version 3 Project schema and migration, the engine's Guest_Cache, the Bounce and Provenance changes, the Guest_Picker chunk, the Pad label and hint, then property tests P71 to P85, browser checks, full checks and `notes.md`.

Language: TypeScript in strict mode, Vitest and fast-check. Every command runs in PowerShell 7. Run `npx vitest run <path>` for a single test run; never use watch mode.

Hard limits for every task:
- Never read, import, edit or add files under `src/rights/` or `tests/rights/`.
- No Worker route, D1 migration, `pipeline/` or Night Shift Crew change.
- No colour literal in any new stylesheet or component; add a token to `src/app/styles/tokens.css` first when one is missing.
- Write no slur anywhere; describe it instead.
- New tests go under `tests/app/` or `tests/worker/` only. Property tests use at least 100 runs and shared generators in `tests/app/generators.ts`. No real record audio and no network access in tests.

## Tasks

- [x] 1. Pure audio modules, schema version 3 and migration
  - [x] 1.1 Create `src/app/audio/guestEntry.ts`
    - Export `MAX_GUESTS` (8), `MAX_GUEST_STEMS` (12), title and artist limits (1 to 120), the `GuestEntry` type, `validGuestKind`, `validateGuestEntry(v, hostRecordId)` and `validateGuests(v, hostRecordId)`.
    - Export `upsertGuestEntry`, `pruneUnusedGuests` and `guestShortTitle` (a re-export of `shortName` from `src/app/lib/shortName.ts`, which stays unedited).
    - Keep the module pure: no I/O, no clock, no DOM, never throws for any input, including NUL and surrogate strings.
    - _Requirements: 4.8, 4.9, 9.1, 9.4, 9.5, 9.6, 9.8_
  - [x] 1.2 Extend `PadSlice` in `src/app/audio/padBank.ts` with optional `record`
    - Validate `record` as a non-empty catalog-id string of at most 100 characters; do not cross-check it against `guests` here.
    - Make the slice-write path (`setPadSlice` or the equivalent replace path) clear `record` when the new slice has none.
    - _Requirements: 6.6, 9.2_
  - [x] 1.3 Move the Project to schema version 3 in `projectSchema.ts` and `projectMigrate.ts`
    - Set `PROJECT_SCHEMA_VERSION` to 3 and add `guests: GuestEntry[]`; keep the `ProjectFile` alias meaning "current version" and add `ProjectFileV2`.
    - `validateProject` runs `validateGuests` first, refuses with `field-out-of-range` any filled Pad whose `slice.record` names no Guest_Entry, refuses a Guest_Entry equal to `recordId`, accepts an empty `guests` list, and keeps the 1 MiB limit.
    - Add `migrateV2` and extend `migrateProject` so v1 goes through v2 to v3 and v3 returns unchanged.
    - The serializer writes only guests that a Pad uses, in order of first use.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.9, 9.10, 10.1, 10.2, 10.3_
  - [x] 1.4 Create `src/app/audio/guestFileName.ts` and `src/app/audio/guestProvenance.ts`
    - `guestTrackName(bankLetter, guestTitle)` gives "bank B, guest Down Home Blues". `guestFileNameParts(guest, bankId)` feeds the existing `exportFileName` unchanged.
    - `audibleRecordIds(schedule, banks, mutedBanks)` returns the Guest_Records with at least one scheduled, unmuted, non-silent Pad event. Reuse the `sounds()` logic of `stemPartition.ts` instead of rewriting it.
    - _Requirements: 12.1, 12.3, 12.4, 13.2, 13.3_
  - [x] 1.5 Name guest Bounce_Tracks in `src/app/audio/stemPartition.ts`
    - `bounceTracksOf` names a bank's Track from the guest when every filled Pad shares one `slice.record`; otherwise it keeps the bank's own name. Event assignment and the one-Track-per-bank partition do not change.
    - _Requirements: 13.1, 13.2, 13.4, 13.5, 13.6, 13.7_

- [x] 2. Guest cache and engine routing
  - [x] 2.1 Create `src/app/engine/guestCache.ts`
    - `createGuestCache({ fetchFile, decode })` with `load`, `get` and `release`. Use a settled map and an in-flight map keyed by `recordId` and kind, so concurrent callers share one request.
    - A failure is never cached. `release()` aborts pending requests, settles them as not ok, and drops every buffer. Accept only same-origin `/audio/` URLs.
    - _Requirements: 8.2, 8.3, 8.4, 8.5, 8.6, 8.8_
  - [x] 2.2 Route guest Pads in `src/app/engine/tableCore.ts`
    - Add an optional `guestCache` dependency. `sliceBuffer` uses the cache when `pad.slice.record` is set, returns `null` while the buffer is absent (silent press, and "loading" state exposed to the UI), and skips the locked-rate render path for guests.
    - Leave the Choke_Group book, voice limit and pitch handling unchanged. Create the cache in the engine and release it when the Project closes or another record opens.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.7, 6.8, 8.6, 8.8_

- [x] 3. Provenance composition
  - [x] 3.1 Create `src/app/screens/SeanceTable/provenanceCompose.ts`
    - `composeProvenance(host, guests, audible, fetchProvenance)` fetches the host first (a host failure returns `host-failed` and ships nothing), then each audible guest in first-use order. A 404 folds that guest out as an Unavailable_Guest.
    - Add the count-and-stems header only when at least one guest is present. Strip every section's trailing closing sentence except the last. With no guests, return the Worker text byte for byte.
    - Reuse the `is404` helper from `bounceDeliver.ts`.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.9, 12.10, 12.11_

- [x] 4. Bounce and Stem_Bounce
  - [x] 4.1 Resolve guest stems in `src/app/engine/bounce.ts`
    - The pad event loop looks up the stem under `` `${record}\u0000${lane}` `` for a guest and under the bare lane for the host. A missing key skips the hit and counts it per bank and record. Host-only Projects keep the old key and old output.
    - _Requirements: 11.2, 11.3, 11.5, 11.6, 11.7_
  - [x] 4.2 Load and re-check guests in `src/app/screens/SeanceTable/bounceRun.ts`
    - Add `loadGuestStems`: one `api.record` re-check per guest the schedule uses, then fetch and decode each kind through the same-origin audio URL. Mark a guest unavailable when it is not cleared or a kind is missing; do not load its audio.
    - Do this after the US-use confirmation and before rendering, for both `createBounceRun` and `createStemBounceRun`. Call `composeProvenance` and deliver the combined Provenance_File before any WAV; save no WAV if it cannot be built.
    - Expose the silent-hit counts per Unavailable_Guest on the run.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 12.8, 12.9, 12.10, 13.8, 14.1, 14.2, 14.3, 14.4, 14.5_
  - [x] 4.3 Show the Unavailable_Guest message in the Bounce dialog and name guest Stem_Bounce files
    - The dialog says "N pad hits from <short title> were silent because the record is not available" for each such record.
    - Guest Bounce_Track files take their artist, title and year from `guestFileNameParts`, and every file name stays unique.
    - _Requirements: 11.4, 13.3, 13.4_

- [x] 5. Guest_Picker chunk and Borrow_Button
  - [x] 5.1 Create `src/app/screens/SeanceTable/guestPicker/guestFilter.ts`
    - `filterListings(listings, hostRecordId, search)` offers only `cleared` records, never the host, case-insensitive match on title, artist or style, grouped by crate in listing order. When 8 guests exist, offer only those 8.
    - `listGuestSpirits(detail)` lists `voice`, `band` and `instrument-*` stems, drops withheld ones and never lists `original`, `clean` or `dust`.
    - _Requirements: 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.5_
  - [x] 5.2 Create `src/app/screens/SeanceTable/useGuestAvailability.ts` (done in useGuests.ts)
    - On Project load, ask the Worker for each Guest_Entry's detail with no audio request. Classify a record as an Unavailable_Guest when it is not cleared, a kind no longer came through, or the Worker did not answer.
    - Expose "Check again", restore playable state on the next check, keep unavailable Guest_Entries on save, and announce the count and short titles once in the Live_Region.
    - _Requirements: 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 8.5_
  - [x] 5.3 Create `src/app/screens/SeanceTable/guestPicker/useGuestPicker.ts` (state lives in GuestPicker.tsx)
    - Hold the dialog state (step, listings, search, chosen record and spirit, load phase, record-detail map). Request audio only when a spirit is chosen, with Cancel aborting the request. Reuse `useChop` for the stretch step and `api.crates`, `api.crate` and `api.record` through the existing client.
    - Map failures to the fixed messages: "The shop did not answer. Nothing was borrowed.", "That record is not on the table. Nothing was borrowed." and "No spirit of this record came through cleanly".
    - _Requirements: 2.7, 2.11, 3.1, 3.4, 3.5, 3.6, 3.7, 8.1, 8.2, 8.3_
  - [x] 5.4 Create `GuestPicker.tsx` and its styles, and add any missing tokens first
    - Build a three-step `<dialog>` (record, spirit, stretch) with focus on the search field, a focus trap, Escape and Close, Back that keeps earlier choices, crate headings, `aria-pressed` or `aria-selected`, mild content notes, and the line "Public domain in the US, our reading of US law, not legal advice." on the record step. Render all text as text, with no photos or logos.
    - Stretch step: the Chop_Panel tools, audition by an explicit play control, "Fill a new bank" and "Fill from this pad" with the "No empty pad in this bank" state. Style it from tokens only, with 44 px targets, and fit 360 x 780 with lists scrolling inside.
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 2.2, 2.6, 2.8, 2.9, 2.10, 3.3, 4.1, 4.2, 4.6, 15.3, 15.4, 15.7, 17.1, 17.2, 17.3, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.11, 17.12, 17.13_
  - [x] 5.5 Wire the Borrow_Button and fills into `PadBankPanel.tsx` and `SeanceTable.tsx`
    - Show the button in Play mode when the host's Export_Offer lists a WAV stem. Open the picker through a dynamic import so the guest chunk stays out of the entry bundle, and return focus to the button on close.
    - "Fill a new bank" names the bank from `guestShortTitle` and makes it current; "Fill from this pad" writes only empty Pads and announces how many slices were left out. Both set `slice.record`, upsert the Guest_Entry, label Pads without any performer name, and offer Undo, which prunes an unused Guest_Entry. Refuse a 27th bank with the existing message.
    - Announce each change in the Live_Region.
    - _Requirements: 1.1, 1.2, 1.3, 1.7, 3.6, 4.3, 4.4, 4.5, 4.7, 4.8, 4.9, 8.7, 6.6, 17.6_

- [x] 6. Pad label, artist text and Guest_Hint
  - [x] 6.1 Add the Guest_Label, artist text and guest-aware `padName` in `PadBankPanel.tsx`
    - Show the short title on each Guest_Pad with an ellipsis cut and the full title in the accessible name. Show the artist on hover and focus; it stays visible under the pointer and Escape dismisses it without moving focus.
    - `padName` gains a `guestOf` argument. An unavailable guest draws the withheld Pad (`--withheld-*`, `--tx-hatch`), shows "unavailable" and names the Pad as silent; a loading Pad shows "loading". The Guest_Label comes from the Guest_Entry, so a saved Project shows guests with no request.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 6.8, 17.4_
  - [x] 6.2 Add `GuestHint.tsx` in the Pad_Bank header (done inline in PadBankPanel.tsx and SeanceTable.tsx)
    - Show each guest's short title, key and tempo from the stem data of the record detail, one line per guest, with "key unknown" or "tempo unknown" for a missing part. It changes no setting.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_
  - [x] 6.3 Carry guests through Project save and load
    - In the Project save and load path (`useProject`), write `guests` through the serializer, read version 1 to 3 through the migration, refuse a `recordId` that differs from the open record, and never fail a load because of an Unavailable_Guest.
    - _Requirements: 9.7, 10.1, 10.2, 10.5, 10.8, 10.10_

- [ ] 7. Tests (property tests P71 to P85, unit, worker and component)
  - [x] 7.1 Add guest generators to `tests/app/generators.ts`
    - Synthetic listings, record details, Guest_Entries, banks with `slice.record`, availability maps and short in-memory buffers. Append only; do not change existing generators.
    - _Requirements: 16.6, 16.7_
  - [x]* 7.2 Write property test P71 in `tests/app/P71-guest-picker-cleared-only.property.test.ts`
    - **Property 1: The Guest_Picker offers exactly the Cleared_Listing, grouped and searched correctly**
    - **Validates: Requirements 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 16.1**
  - [x]* 7.3 Write property test P72 in `tests/app/P72-guest-provenance-set.property.test.ts`
    - **Property 14: The combined Provenance_File lists the host first and each audible guest once, with one closing sentence**
    - **Validates: Requirements 12.1, 12.3, 12.4, 12.6, 12.7, 16.3**
  - [x]* 7.4 Write property test P73 in `tests/app/P73-guest-migration-lossless.property.test.ts`
    - **Property 13: Guest migration is lossless and total**
    - **Validates: Requirements 9.10, 10.1, 10.2, 10.3, 16.4**
  - [x]* 7.5 Write property test P74 in `tests/app/P74-unavailable-guest-silent.property.test.ts`
    - **Property 15: Unavailable_Guest hits render as silence and loading never fails**
    - **Validates: Requirements 10.4, 10.5, 11.3, 11.4, 16.5**
  - [ ]* 7.6 Write property test P75 in `tests/app/P75-guest-spirit-listing.property.test.ts` (skipped, optional: see notes.md)
    - **Property 2: Listed Guest_Spirits are the record's own non-withheld separated stems**
    - **Validates: Requirements 3.1, 3.2, 3.5**
  - [ ]* 7.7 Write property test P76 in `tests/app/P76-guest-fill-attribution-undo.property.test.ts` (skipped, optional: see notes.md)
    - **Property 3: A guest fill writes the right attribution and undo restores the Project exactly**
    - **Validates: Requirements 4.3, 4.4, 4.8, 4.9**
  - [ ]* 7.8 Write property test P77 in `tests/app/P77-guest-pad-accessible-name.property.test.ts` (skipped, optional: see notes.md)
    - **Property 4: A Pad's accessible name names its source, including an unavailable guest**
    - **Validates: Requirements 5.4, 5.6**
  - [ ]* 7.9 Write property test P78 in `tests/app/P78-pad-voice-plan-record-independent.property.test.ts` (skipped, optional: see notes.md)
    - **Property 5: A Pad's voice plan does not depend on `slice.record`**
    - **Validates: Requirements 6.1, 6.2**
  - [ ]* 7.10 Write property test P79 in `tests/app/P79-pad-slice-overwrite-clears-guest-ref.property.test.ts` (skipped, optional: see notes.md)
    - **Property 6: Writing a slice with no Guest_Ref clears the previous one**
    - **Validates: Requirements 6.6**
  - [ ]* 7.11 Write property test P80 in `tests/app/P80-guest-pad-silent-while-loading.property.test.ts` (skipped, optional: see notes.md)
    - **Property 7: A Guest_Pad whose audio is not cached never sounds**
    - **Validates: Requirements 6.8**
  - [ ]* 7.12 Write property test P81 in `tests/app/P81-guest-cache-contract.property.test.ts` (skipped, optional: see notes.md)
    - **Property 8: The Guest_Cache loads each key once, never caches a failure, and release clears everything**
    - **Validates: Requirements 8.3, 8.4, 8.5, 8.8**
  - [ ]* 7.13 Write property test P82 in `tests/app/P82-guest-validation-refusal.property.test.ts` (skipped, optional: see notes.md)
    - **Property 9: The validator refuses a Guest_Entry or Guest_Ref exactly when the rules say, and never throws**
    - **Validates: Requirements 9.3, 9.4, 9.5, 9.6**
  - [ ]* 7.14 Write property test P83 in `tests/app/P83-guest-serializer-first-use-order.property.test.ts` (skipped, optional: see notes.md)
    - **Property 10: The serializer writes exactly the used Guest_Entries, in first-use order**
    - **Validates: Requirements 9.7**
  - [ ]* 7.15 Write property test P84 in `tests/app/P84-host-only-unaffected.property.test.ts` (skipped, optional: see notes.md)
    - **Property 11: A host-only Project's schedule, render and partition are unaffected**
    - Compare against a frozen fixture captured before this spec's changes.
    - **Validates: Requirements 11.5**
  - [ ]* 7.16 Write property test P85 in `tests/app/P85-guest-bank-track-naming.property.test.ts` (skipped, optional: see notes.md)
    - **Property 12: A bank whose Pads share one guest is named from that guest**
    - **Validates: Requirements 13.1, 13.2**
  - [x]* 7.17 Write the Worker fixture test in `tests/worker/guest-listing.test.ts`
    - With a fixture catalog holding a 1926 sealed record, a withheld, a hidden, a `pending` and a `serious` record, assert none appears as `cleared` in the listings the picker reads, and that a missing and an uncleared record get the same refusal.
    - _Requirements: 15.8, 16.2_
  - [x]* 7.18 Update existing tests whose subject this spec changes
    - Add the new pure modules to the purity scanner's file list; update the accepted `schemaVersion` values, the Pad_Slice shape and the Bounce Provenance_File expectations. List each updated test for `notes.md`. Do not touch `tests/rights/`.
    - Extend the partition and zip property generators and the bounce-parity fixtures with one guest-bearing case.
    - _Requirements: 16.9, 19.7_
  - [ ]* 7.19 Write unit and component tests (skipped, optional: see notes.md)
    - Borrow_Button, picker steps, focus trap, Back, error messages, Guest_Label, artist text dismissal, Guest_Hint, unavailable Pad, each passing the existing accessibility scanner.
    - Spy tests: no `/audio/` request before a spirit is chosen, no second fetch for a cached spirit, a guest re-check before Bounce, a host provenance failure ships nothing, a host-only Project gives identical events and Provenance_File.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.6, 2.7, 3.4, 3.7, 4.6, 5.3, 7.3, 8.1, 8.4, 11.1, 12.10, 16.8, 16.9_

- [x] 8. Checkpoint - Ensure all tests pass
  - Run `npx vitest run tests/app tests/worker` and `npm run typecheck`. Ensure all tests pass, ask the user if questions arise.

- [x] 9. Browser checks and screenshots
  - [x] 9.1 Extend `scripts/check-browser.ts` with the guest checks (done in scripts/check-guest-scenario.ts, see notes.md)
    - At 1280 x 800, 768 x 1024 and 360 x 780, open `columbia-14093-d-down-home-blues` with a starter and check: the Borrow_Button is visible and at least 44 x 44 px; the picker opens by pointer and keyboard with focus on search; a crate heading and a record show; `columbia-503-d-paddlin-madelin-home` (sealed) is absent; search narrows the list; record then spirit shows a waveform; "Fill a new bank" shows the Guest_Label on the first Pad; the artist text shows on focus; Escape returns focus to the Borrow_Button.
    - Record network requests: no guest `/audio/` request before a spirit is chosen, exactly one after. Check that a Guest_Pad flashes from its key and that scroll width equals client width at each size.
    - Save a Project with a guest, reload and check the label returns; load a version 3 fixture with an uncleared guest and check the Pads read "unavailable" and the table stays usable. Open the Bounce dialog, check the US-use confirmation shows first, confirm, and check the Provenance_File names the host first and the guest after.
    - Check controls are at least 44 x 44 px, no colour literal in computed inline styles, and visible focus on each Tab stop. Request only the Dev_Server origin.
    - If `localhost:5173` does not answer, do not start a server: note that the checks did not run and why, and leave the task open. Name any failing check and measurement in the notes.
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.8, 18.9, 18.10_
  - [x] 9.2 Extend `scripts/look-v2-shots.ts` with the guest screenshots (screenshots come from scripts/check-guest-scenario.ts, see notes.md)
    - At each viewport, save screenshots of the picker record step, spirit step, stretch step, a bank with Guest_Pads and the Guest_Hint, and an unavailable Pad into `.kiro/specs/guest-spirits/checks/`, with measurements and pass or fail. Leave earlier specs' check folders unchanged.
    - _Requirements: 18.7, 18.8_
  - [x] 9.3 Create `scripts/check-guest-scenario.ts` for the borrow-and-bounce-stems scenario
    - On `columbia-14093-d-down-home-blues` (host), borrow from `okeh-8268-your-jelly-roll-is-good`: pick the record and a spirit, chop and fill a new bank, record a few hits into the Pad_Step_Row, then run Bounce stems and confirm US use.
    - Check the zip holds a guest Bounce_Track whose file name carries the OKeh record's artist and title and whose name reads "bank <letter>, guest <short title>", that no WAV mixes the two records, and that the Provenance_File lists Down Home Blues first and the OKeh record second with one closing sentence.
    - Save screenshots at 1280 x 800, 768 x 1024 and 360 x 780 into `.kiro/specs/guest-spirits/checks/`. Run it with `npx tsx scripts/check-guest-scenario.ts`. Same Dev_Server rules as 9.1.
    - _Requirements: 11.2, 12.1, 12.5, 13.1, 13.2, 13.3, 13.8, 14.1, 18.1, 18.5, 18.7_
  - [x] 9.4 Add a guest-chunk marker to `scripts/check-bundle.ts`
    - Extend the eager-chunk check, as the table chunk marker does, so the entry chunk fails the check if it statically imports the guest chunk.
    - _Requirements: 8.7, 19.1_

- [x] 10. Full checks and notes
  - [x] 10.1 Run the full checks in PowerShell and fix every failure
    - `npm run typecheck`, `npm test` (the whole suite, with `tests/rights/` unchanged: confirm with `git status --short tests/rights src/rights`), `npm run build`, `npm run check:bundle`, `npm run check:licenses`.
    - Confirm no new npm dependency (`git diff --stat package.json package-lock.json`).
    - _Requirements: 15.2, 19.1, 19.2, 19.3, 19.4, 19.5, 19.6_
  - [x] 10.2 Run the browser checks and the scenario
    - `npx tsx scripts/check-browser.ts`, `npx tsx scripts/look-v2-shots.ts` and `npx tsx scripts/check-guest-scenario.ts`, only if `localhost:5173` answers. Do not start a server.
    - _Requirements: 18.1, 18.9, 18.10_
  - [x] 10.3 Write `.kiro/specs/guest-spirits/notes.md`
    - Record: files added and changed; tests updated under 7.18 with the reason for each; results of every command in 10.1; browser check and scenario results with the screenshot paths, or why they did not run; the Requirement 13 decision (one Track per bank, named from the guest only when every filled Pad shares one guest, mixed banks keep the bank's name); and any open items.
    - _Requirements: 18.9, 18.10, 19.7_

## Notes

- Tasks marked with `*` are optional test sub-tasks and can be skipped for a faster MVP. The property tests protect the rule that no uncleared record reaches a song, so skip them with care.
- Property numbers P71 to P85 follow the design; its Property 1 to 15 headings map as P71, P75, P76, P77, P78, P79, P80, P81, P82, P83, P84, P85, P73, P72, P74.
- Guest Spirits adds no rights logic. Every rights decision comes from the Worker's listing, detail, audio and provenance responses.
- Only sub-tasks 9.1 to 10.2 need a running Dev_Server; everything else runs offline.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "2.1"] },
    { "id": 1, "tasks": ["1.3", "1.4", "2.2", "4.1", "5.1"] },
    { "id": 2, "tasks": ["1.5", "3.1", "5.2", "5.3", "7.1"] },
    { "id": 3, "tasks": ["4.2", "5.4", "6.3", "7.2", "7.3", "7.4", "7.6", "7.9", "7.10", "7.11", "7.12", "7.13", "7.14", "7.16", "7.17"] },
    { "id": 4, "tasks": ["4.3", "5.5", "7.5", "7.15", "7.18"] },
    { "id": 5, "tasks": ["6.1", "7.7"] },
    { "id": 6, "tasks": ["6.2", "7.8", "9.4"] },
    { "id": 7, "tasks": ["7.19", "9.1", "9.2", "9.3"] },
    { "id": 8, "tasks": ["10.1"] },
    { "id": 9, "tasks": ["10.2"] },
    { "id": 10, "tasks": ["10.3"] }
  ]
}
```
