# Implementation Plan: Catalog API

## Overview

The implementation language is TypeScript in strict mode, as set in the design. The plan starts with tooling (versions, `cf` CLI help output, config, Vitest projects), then a checkpoint that runs the unedited rights tests. After that it builds the pure core (`policy.ts` and its helpers), the storage layer, the importer, publisher, queue and unlock logic, the Worker routes, the `cf` ports and scripts, the fixture cross-check, and CI. Each checkpoint makes one local commit and nothing is pushed.

Standing constraints for every task:

- Never run `cf deploy` (with or without `--dry-run`) and never run any command with `--remote`. Create no Cloudflare resource.
- Never edit anything in `src/rights/` or `tests/rights/`. If any rights test would need a change, stop all work and tell the owner before doing anything else.
- Add no Wrangler config file. `cloudflare.config.ts` has no `domains`.
- Never download a file with `Invoke-WebRequest` or `curl`. Read documentation only with the `web_fetch` tool or the cloudflare-docs MCP search.
- Every command and script runs in PowerShell 7 on Windows 11, with no bash-only syntax.
- Write no slur anywhere (code, tests, fixtures, commits, notes). Describe it instead.
- Do not run watch-mode commands. Use `vitest --run` forms only.

## Tasks

- [x] 1. Tooling and environment
  - [x] 1.1 Record versions and peer ranges
    - Run `npm ls`, `npm view @cloudflare/vitest-plugin version peerDependencies`, and `npm view cf version` (and `npm view @cloudflare/vite-plugin version peerDependencies`) from PowerShell
    - Write `.kiro/specs/catalog-api/tooling-notes.md` with a "Versions" section: Vitest stays at 5.1.0, `@cloudflare/vitest-plugin` 1.9.0 pinned exactly (no caret or tilde) with its peer range, the `cf` CLI version, and the versions chosen for `@cloudflare/vite-plugin`, `vite`, `@vitejs/plugin-react`, `react`, `react-dom` and `tsx`
    - Read the plugin's own documentation with `web_fetch` or the cloudflare-docs MCP search to record its configuration API
    - Do not change the Vitest version
    - _Requirements: 12.14, 14.12, 14.13_

  - [x] 1.2 Capture `cf` help output and confirm config fields
    - After `cf` is installed as an exact-pinned dev dependency, run `npx cf <command> --help` for each command the design uses: `d1 raw`, `d1 migrations apply`, `r2 objects get`, `r2 objects put`, `r2 objects list`, `workers types`, `dev`, `build`
    - Paste each output into a "CLI help" section of `.kiro/specs/catalog-api/tooling-notes.md`
    - Confirm against that output (and `web_fetch` of the `cf` docs) every field the config needs: `defineConfig` import path, `worker.name`, `compatibilityDate`, `entrypoint`, `assets` and its run-worker-first key and pattern syntax, the `bindings.assets`, `bindings.d1` and `bindings.r2` helper arguments, and `triggers.scheduled` arguments. Record the confirmed shape in the notes
    - Record whether `cf d1 raw` accepts a SQL file or bound parameters, and decide in the notes whether `sql-literal.ts` is needed (only if it accepts neither)
    - Record whether `--local` works for `d1 raw`, `d1 migrations apply` and `r2 objects get|put|list`, and whether `cf workers types` runs offline
    - STOP and tell the owner if the local `cf` commands cannot do a required job. Do not substitute Miniflare
    - _Requirements: 12.14, 12.15, 12.16, 12.17_

  - [x] 1.3 Write `cloudflare.config.ts` and a minimal Worker entry
    - Create `cloudflare.config.ts` using only the fields confirmed in 1.2: Worker name `gramophantom`, entrypoint `src/worker/index.ts`, assets with run-worker-first patterns `/api/*`, `/audio/*`, `/mcp`, `/mcp/*` and single-page-app fallback, bindings `ASSETS`, `DB` (D1) and `AUDIO` (R2) by name only, and a scheduled trigger `0 12 * * *`
    - Include no `domains`, no `r2.dev` setting, no bucket custom domain and no presigned URLs
    - Create a minimal `src/worker/index.ts` stub that exports `{ fetch, scheduled }` and refuses everything, so the config and Vitest project load
    - Run `npx cf workers types` (only if 1.2 showed it works offline) to generate `.cloudflare/types/index.d.ts`; otherwise write `src/worker/env.ts` by hand with the `Env` interface
    - Do not run `cf deploy` or any `--remote` command
    - _Requirements: 12.1, 12.2, 12.5, 12.8, 12.9, 12.14, 12.18_

  - [x] 1.4 Set up the Vitest projects, scripts and TypeScript config
    - Install pinned dev dependencies recorded in 1.1 (exact versions, no ranges): `@cloudflare/vitest-plugin`, `cf`, `@cloudflare/vite-plugin`, `vite`, `@vitejs/plugin-react`, `react`, `react-dom`, `tsx`. Leave `vitest` at 5.1.0
    - Create `vitest.config.ts` with two projects: `node` (tests/rights and node-side catalog tests under `tests/catalog/cli` and the pure catalog tests) and `workerd` (Worker and storage tests through `cloudflareTest({ config: true, ... })` with `readD1Migrations("migrations")` and a setup file that applies migrations). Use the plugin API recorded in 1.1
    - Decide the split of `tests/catalog/**` between the two projects by file: pure tests in `node`, tests that need D1 or R2 in `workerd`. Document the naming rule in `vitest.config.ts` comments
    - Add scripts to `package.json`: `test:rights` (unchanged behaviour: `vitest --run tests/rights`), `test:catalog` (`vitest --run tests/catalog tests/worker`) and `typecheck` that runs `cf workers types` first when 1.2 showed it works offline, then `tsc --noEmit`, plus the worker tsconfig
    - Keep `tsconfig.json` for `src/rights`, `src/app` and `tests/rights`; add `tsconfig.worker.json` for `src/catalog`, `src/worker`, `tests/catalog`, `tests/worker`, `cloudflare.config.ts` and `.cloudflare/types`; make `typecheck` check both
    - Add `.cloudflare/` to `.gitignore`
    - Create `tests/catalog/helpers.ts` skeleton for the table-reset helper used by Worker tests
    - _Requirements: 12.10, 12.11, 14.1, 14.3, 14.12, 14.13_

- [x] 2. Checkpoint - Rights tests unedited
  - From PowerShell run `npm run typecheck`, `npm run test:rights` and `npm run test:catalog`
  - The rights tests must pass with no edit to `src/rights/` or `tests/rights/`. If any rights test would need a change, stop all work and tell the owner before doing anything else
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 14.12, 14.14, 14.15_

- [x] 3. Pure catalog core
  - [x] 3.1 Create domain types, clock, gate input and manifest helpers
    - `src/catalog/types.ts`: `Rating`, `Crate`, `StemFormat`, `StemKind`, `StemStatus`, `Decision`, `RefusalReason`, `Evidence`, `StoredSide`, `StoredDisc`, `StemRow`, `StoredResult`, `Decoded<T>`, list and API shapes
    - `src/catalog/clock.ts`: `currentUsWideDate(now)` returning a `CalendarDate` or `null` for a non-finite number or a date outside 1800 to 2100, built on `usWideDate` from `src/rights/index.js`
    - `src/catalog/gate-input.ts`: `StoredDisc` to `DiscInput` (two sides) or `GateInput` (one side), passing `null` through untouched
    - `src/catalog/manifest.ts`: the `gramophantom-manifest/1` shape and strict field validation helpers (the 13 required keys plus the four optional keys `tempoMap`, `musicalKey`, `loopPoints` and `durationSec`; any other key refused, `kbps` positive integer or `null`, `quality` object or `null` only for `original`)
    - Import the rights gate only through `src/rights/index.js`
    - _Requirements: 4.2, 6.1, 6.9, 6.11, 13.3_

  - [x] 3.2 Create shared generators
    - `tests/catalog/generators.ts`: Catalog generator (`catalogFile`, random ratings, crates, one- and two-sided discs, null and non-null facts, all three confidences, the three `versionRegistration` forms, arbitrary Unicode names and notes), `invalidCatalogFile` (mutates a valid file at a chosen path), Date generator (`usWideDate` clustered around every December 31 and January 1 from 1990 to 2070, plus uniform dates), Stem generator (`manifestFile`, `stemRow`, including missing model and version and a flag that corrupts hash or byte count), Store state generator (`storeState` with Visible, `serious`, `pending`, invalid rating, Withdrawn, cleared, locked with and without a free-on date, each labelled with its intended visibility)
    - These are the only generators; every property test imports from this file
    - _Requirements: 14.2_

  - [x] 3.3 Implement D1 mapping
    - `src/catalog/d1-mapping.ts`: `encodeBool`, `decodeBool`, `encodeFact`, `decodeFact`, `encodeVersionRegistration`, `decodeVersionRegistration` (the unchecked, none, registered mapping), `calendarToText`, `textToCalendar`, `decodeDisc`, `decodeStem`, `rowToResult`
    - Never use truthiness for a fact: `true` is 1, `false` is 0, `null` is NULL, and each reads back unchanged
    - A confidence outside the three values, a boolean outside 0/1/NULL, a non-integer year, a rating outside the four, a crate outside the five, broken JSON, or a half-set fact makes the whole disc decode fail; the rating decodes to `"invalid"` so the Policy can refuse it
    - _Requirements: 2.16, 3.2, 3.7, 13.1_

  - [x] 3.4 Write unit tests for D1 mapping
    - Test `encodeBool`/`decodeBool`, `encodeFact`/`decodeFact`, the three `versionRegistration` forms, and synthetic bad rows (confidence `"HIGH"`, rating `"Pending"`, boolean `2`, year `1799`, broken JSON), each decoding to a failure
    - _Requirements: 2.16, 3.7, 13.1_

  - [x] 3.5 Implement the Catalog_Validator
    - `src/catalog/validator.ts`: `validateCatalogFile(input)` returning `{ ok: true, file, warnings }` or `{ ok: false, errors: { path, message }[] }`, collecting every error with its JSON path
    - Check `format` is `gramophantom-catalog/1`, id pattern and uniqueness across discs and sides, one or two sides per disc, confidence exactly `high`/`medium`/`low` (case-sensitive), years whole numbers from 1800 to 2100 (issue, song rights, registration), `versionRegistration` shape, five crates, four ratings, `null` facts accepted as not researched, unknown keys reported as warnings
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10_

  - [x] 3.6 Write unit tests for the validator
    - One test per criterion in Requirement 1 using `invalidCatalogFile`; every mutated path appears in the error list; a valid file gives no errors; the launch catalog validates
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10_

  - [x] 3.7 Implement the Policy module
    - `src/catalog/policy.ts`: the `Policy` interface and default export with `assessDisc`, `decideRecordPage`, `parseStemRequest`, `decideAudio`, `decideProvenance`, `decidePublish`, `decideQueue`, `decideUnlock`
    - It re-runs the gate (`evaluate` / `evaluateDisc`) on stored facts for the date it is given, never trusting a stored result; Visible means not withdrawn and rating exactly `none` or `mild`; Known_Free_On, Listable, Arriving, audio, provenance, publish, queue and unlock rules as in the design
    - No I/O, no clock, no `node:` import, no `crypto`; every exported function catches its own errors and returns a refusal
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.6, 4.7, 4.8, 4.9, 5.1, 5.3, 5.4, 6.6, 6.7, 6.9, 6.10, 6.11, 7.2, 7.3, 7.4, 9.5, 9.6, 11.8_

  - [x] 3.8 Write unit tests for the Policy
    - Garbage input to every function never returns `allow` and never throws
    - Visibility for each rating and for Withdrawn; Known_Free_On for each lock reason; audio and stem-request rules (kinds, default format, withheld stems); publish refusals (hash mismatch, hidden, pending, withdrawn, unknown, locked without date, missing model or version, out-of-set values); queue membership; unlock skip rules
    - A source check confirms `policy.ts` imports nothing from `node:`, D1, R2, `crypto` or a clock
    - _Requirements: 4.1, 4.2, 4.6, 4.7, 4.8, 4.9, 5.1, 5.3, 5.4, 6.6, 6.7, 6.11_

  - [x] 3.9 Implement listing functions
    - `src/catalog/listing.ts`: `crateCounts`, `crateList`, `search`, `arrivals` over assessments and sides, with crate display names (Blues, Hot Jazz, Dance Band, Old-Time, Stage and Parlor); each filters only on the Policy's `listing` decision and contains no rule of its own
    - Search is case-insensitive over title, performers and personnel on the trimmed query
    - _Requirements: 8.3, 8.4, 8.8, 8.10, 8.12, 8.17_

  - [x] 3.10 Write property test for hidden records
    - Create `tests/catalog/P7-hidden-never-appear.property.test.ts`
    - **Property 2: P7 - Hidden, pending and withdrawn records never appear**
    - Requirement tags: R2.2, R2.6
    - Runs pure (Node project): `policy.ts` and `listing.ts` only, compared with the oracle label from the Store state generator, not with the Policy's own output
    - Generators: Store state, Date; at least 100 iterations; comment `// Feature: catalog-api, Property 2: ...`
    - **Validates: Requirements 4.8, 4.9, 5.2, 5.3, 5.4, 8.3, 8.4, 8.8, 8.10, 8.12**

  - [x] 3.11 Implement the Provenance_Builder
    - `src/catalog/provenance.ts`: `buildProvenance` (pure) and `renderProvenanceText`, with lines in the design's order, the transfer credit with source link, the artist credit, the content note for `mild`, Published_Stems (kind, format, model, version, settings), and the exact closing note with the date evaluated
    - Names and notes exactly as stored; never an image link, photo or label logo; JSON form carries the same facts
    - _Requirements: 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.12_

  - [x] 3.12 Write property test for provenance facts
    - Create `tests/catalog/P11-provenance-names-facts.property.test.ts`
    - **Property 3: P11 - A cleared, visible record's provenance file names its facts**
    - Requirement tags: R5.1, R2.4
    - Runs pure (Node project): `provenance.ts` and `policy.ts` only
    - Generators: Catalog (filtered to cleared, Visible sides at the generated date), Date; at least 100 iterations
    - **Validates: Requirements 10.3, 10.5, 10.6, 10.7, 10.12**

- [x] 4. Checkpoint - Pure core
  - From PowerShell run `npm run typecheck`, `npm run test:rights` and `npm run test:catalog`
  - Ensure all tests pass, ask the user if questions arise.
  - Make one local commit, "catalog-api: pure core (policy, validator, mapping, listing, provenance)". Do not push.

- [x] 5. Storage, importer, publisher, queue and unlock
  - [x] 5.1 Create the D1 migration
    - `migrations/0001_catalog.sql` with `discs`, `sides`, `gate_results`, `stems`, `unlock_runs`, indexes and CHECK constraints exactly as in the design, including the unique `(side_id, kind, format)`, stem columns for tempo map, key and loop points, and the published-needs-model-and-version check
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

  - [x] 5.2 Create ports and the Worker store adapters
    - `src/catalog/ports.ts`: `SqlPort` (run, all, batch with bound parameters), `ObjectPort`, `BlobSource`
    - `src/worker/d1-store.ts`: `SqlPort` over D1 `prepare().bind()` and `ObjectPort` over R2; D1 and R2 failures propagate so callers refuse
    - Complete `tests/catalog/helpers.ts` with the table-reset helper (`unlock_runs`, `stems`, `gate_results`, `sides`, `discs`) and R2 cleanup
    - _Requirements: 3.1, 13.2_

  - [x] 5.3 Implement bio parsing
    - `src/catalog/bios.ts`: strict front-matter parser; a bio is returned only when `approved` is exactly `true` and at least one `sources` URL exists; no front matter, parse failure, other `approved` values or no sources give no bio
    - _Requirements: 2.10, 2.11, 2.12_

  - [x] 5.4 Write unit tests for bios
    - Examples for each refusal case, plus a small fast-check test that a bio is stored only when `approved` is exactly `true` and a source URL exists
    - _Requirements: 2.10, 2.11, 2.12_

  - [x] 5.5 Implement the Catalog_Importer core
    - `src/catalog/importer.ts`: `planImport`, `applyImport`, `importCatalog`; evaluate through `policy.assessDisc` (`evaluateDisc` for two sides, `evaluate` for one); upsert by id; classify inserted, updated, unchanged; compute counts; `wouldWithdraw` blocks the import (nothing written) unless `withdrawMissing`; Sides in the file clear Withdrawn; rating taken only from the file; no timestamps written
    - One statement group per disc, each under 20,000 characters
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.13, 2.15, 2.16, 5.7_

  - [x] 5.6 Write unit tests for the importer
    - Run in workerd: counts, withdraw blocked without the flag and nothing written, withdraw with the flag, withdrawn side returning clears the state, bio stored and not stored, ratings only from file, one-sided and two-sided evaluation, a grep check that `rating` is written only in `importer.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.8, 2.9, 2.10, 2.11, 2.12, 2.13, 2.15, 5.7_

  - [x] 5.7 Write property test for import idempotence
    - Create `tests/catalog/P18-import-twice-equals-once.property.test.ts`
    - **Property 6: P18 - Importing a catalog twice equals importing it once**
    - Requirement tags: R1.1
    - Runs in workerd with local D1: dump `discs`, `sides`, `gate_results` after the first and second import and compare; the second import reports every side unchanged
    - Generators: Catalog, Date; at least 100 iterations
    - **Validates: Requirements 2.6, 2.7**

  - [x] 5.8 Write property test for stored fact round-trip
    - Create `tests/catalog/P25-stored-facts-round-trip.property.test.ts`
    - **Property 8: P25 - Stored gate facts round-trip exactly**
    - Requirement tags: R1.1
    - Runs in workerd with local D1: read back through `decodeDisc`, deep-equal the file's facts (including `null`, `false`, `0` and confidences), and compare the gate result from `policy.assessDisc` with `evaluate` / `evaluateDisc` called straight on the file's facts, for any date
    - Generators: Catalog, Date; at least 100 iterations
    - **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.16, 3.2**

  - [x] 5.9 Implement the Publisher core
    - `src/catalog/publisher.ts`: `publish(manifest, io, db, bucket, date, deps)`; refuse the whole manifest on a wrong `format`; per file read bytes, compute SHA-256 with WebCrypto, assess the side, call `policy.decidePublish`; on allow skip if row and object already match, else upload unchanged bytes first and then upsert the stem row (SHA-256, bytes, source URL, model, version, settings, quality); continue after a refusal; report each refused file with its reason
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.15_

  - [x] 5.10 Write unit tests for the publisher
    - Run in workerd: original with `{}` settings and `null` quality, locked side with a free-on date accepted, out-of-set kind, format or status refused, hash and byte mismatch, unreadable file, hidden, pending, withdrawn, unknown and locked-no-date sides refused, skip-and-continue, report contents, same manifest twice leaves D1 and R2 unchanged
    - _Requirements: 6.1, 6.2, 6.3, 6.5, 6.6, 6.7, 6.9, 6.10, 6.11, 6.12, 6.13, 6.15_

  - [x] 5.11 Write property test for stored SHA-256
    - Create `tests/catalog/P6-sha256-matches-bytes.property.test.ts`
    - **Property 1: P6 - The stored SHA-256 matches the file bytes**
    - Requirement tags: R2.1
    - Runs in workerd with local D1 and R2 (not policy-only: the claim is about what reaches storage); in-memory `PublishIO`, `env.DB` and `env.AUDIO` behind the ports
    - Generators: Stem, Store state; at least 100 iterations
    - **Validates: Requirements 6.3, 6.4, 6.5, 6.15**

  - [x] 5.12 Write property test for published stem provenance
    - Create `tests/catalog/P15-published-stem-names-model.property.test.ts`
    - **Property 5: P15 - A published stem names its model, version and settings**
    - Requirement tags: R3.5
    - Runs in workerd with local D1 and R2, same harness as P6
    - Generators: Stem (missing and empty model or version, `{}` settings, nested settings), Store state; at least 100 iterations
    - **Validates: Requirements 3.3, 6.7, 6.8**

  - [x] 5.13 Implement the Queue_Writer core
    - `src/catalog/queue.ts`: `buildQueue(discs, stemsBySide, date)` using `policy.decideQueue`, and `renderQueue` for `gramophantom-queue/1`; both lists sorted by side id in code-point order; fixed key order, two-space indent, `\n` line endings; no timestamp or date; `originalKey` prefers WAV over MP3, else `null`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

  - [x] 5.14 Write unit tests for the queue
    - Membership against an oracle from the Store state generator, transcript list for pending vocal sides, no withdrawn, `serious` or locked sides outside the transcript list, two runs on unchanged data give identical bytes
    - _Requirements: 7.2, 7.3, 7.4, 7.5_

  - [x] 5.15 Implement the unlock logic and cron handler
    - `src/catalog/unlock.ts`: `planUnlock` using `policy.decideUnlock`
    - `src/worker/cron/unlock.ts`: `runUnlock(db, date, deps)` loads every locked side (including Hidden and withdrawn) with its disc, re-evaluates two-sided discs with `evaluateDisc`, skips sides already evaluated for the date, writes one disc in one `db.batch`, leaves cleared sides alone, continues after a failed disc (leaving its rows unchanged and logging the id and category), and writes the `unlock_runs` row last with additive counts
    - The scheduled handler computes `usWideDate(controller.scheduledTime)`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8_

  - [x] 5.16 Write unit tests for the unlock job
    - Run in workerd: locked sides update when the date arrives, cleared sides untouched, hidden locked sides re-evaluated, two-sided disc keeps shared facts, log counts, fault injection on one disc leaves it unchanged while the others update, a second run changes nothing
    - _Requirements: 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8_

  - [x] 5.17 Write property test for unlock idempotence
    - Create `tests/catalog/P19-unlock-twice-equals-once.property.test.ts`
    - **Property 7: P19 - Running the unlock twice equals running it once**
    - Requirement tags: R1.5
    - Runs in workerd with local D1: import at an earlier date, call `runUnlock` once or twice for the later date, compare `gate_results` and `unlock_runs`; locked sides equal a fresh evaluation, cleared sides unchanged
    - Generators: Store state, Date (clustered around December 31 and January 1); at least 100 iterations
    - **Validates: Requirements 11.2, 11.3, 11.4, 11.5, 11.6, 11.8**

- [x] 6. Checkpoint - Storage and jobs
  - From PowerShell run `npm run typecheck`, `npm run test:rights` and `npm run test:catalog`
  - Ensure all tests pass, ask the user if questions arise.
  - Make one local commit. Do not push.

- [x] 7. Worker routes and placeholder app
  - [x] 7.1 Implement response helpers and Range parsing
    - `src/worker/response.ts`: `refusal(method)` built from constants only, `methodNotAllowed()` with `Allow` and `Cache-Control: no-store`, `json()`, `logRefusal(reason, id)` (id logged only when it matches the id pattern; no record content)
    - `src/worker/range.ts`: pure `parseRange(header, size)` returning `full`, `{ start, end }` or `unsatisfiable` for `a-b`, `a-`, `-n`; invalid or multiple ranges are ignored (full body)
    - _Requirements: 9.7, 9.9, 9.10, 9.13, 13.4_

  - [x] 7.2 Write unit tests for response helpers and Range parsing
    - `parseRange`: `a-b`, `a-`, `-n`, start past the end, `bytes=-0`, malformed header, multiple ranges
    - `refusal()`: GET and HEAD have the same status and headers, body empty only for HEAD; a test pins whether workerd keeps `Content-Length` on a bodiless HEAD and removes it from both GET and HEAD if not
    - `logRefusal` never logs titles, performers or notes
    - _Requirements: 9.7, 9.9, 9.13, 9.18, 13.4_

  - [x] 7.3 Implement the Catalog_API routes
    - `src/worker/routes/api.ts`: `GET /api/crates`, `/api/crates/:crate`, `/api/records/:id`, `/api/search?q=`, `/api/arrivals?year=`; 405 with `Allow: GET` for other methods; Refusal for unknown crate, unknown path, hidden, unknown and malformed ids; 400 for bad `q` (missing, empty after trim, over 100 characters) and bad `year`
    - Every handler loads discs, calls `policy.assessDisc` with the US_Wide_Date, and uses the Policy's decisions; arriving records have no `stems` key; mild records carry the content note; every Visible record carries credit and archive credit; bio only when approved; evidence notes shown with their evidence
    - _Requirements: 5.5, 5.6, 5.8, 5.9, 5.10, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14, 8.15, 8.16, 8.17, 13.1, 13.2, 13.3_

  - [x] 7.4 Implement the Audio_Route
    - `src/worker/routes/audio.ts`: method check first (405 with `no-store`, touching neither D1 nor R2); `parseStemRequest` with format default `mp3`; date; load disc; `assessDisc` and `decideAudio`; R2 `head` with size equal to stored `bytes`; 200, 206 with `Content-Range`, or 416 with `Content-Range: bytes */<size>`; `Accept-Ranges: bytes`, `Cache-Control: no-store` and `nosniff` on every response; HEAD runs the same checks and returns the same status and headers without a body; every failure is the Refusal
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12, 9.13, 9.14, 9.15, 9.16, 9.17, 9.18_

  - [x] 7.5 Implement the Provenance_Route and the `/mcp` route
    - `src/worker/routes/provenance.ts`: check order fixed as in the design (method, date, disc and `assessDisc`, `decideProvenance`, then `us=confirmed` giving 400, then stems, `buildProvenance`); `text/plain; charset=utf-8` or JSON for `Accept: application/json`; `Cache-Control: no-store`
    - `src/worker/routes/mcp.ts`: answers every request with the Refusal until an MCP server exists
    - _Requirements: 10.1, 10.2, 10.8, 10.9, 10.10, 10.11, 12.3, 12.4_

  - [x] 7.6 Wire the Worker
    - Replace the stub: `src/worker/env.ts` (if needed), `src/worker/router.ts` (method and path dispatch), and `src/worker/index.ts` with `createWorker({ policy, now })` (default real Policy and clock) exporting `{ fetch, scheduled }`; `/api/*`, `/audio/*` and `/mcp` go to routes, other paths fall back to `env.ASSETS.fetch`; every route sits in an outer `try`/`catch` returning the Refusal; a throwing Policy gives the Refusal
    - _Requirements: 4.5, 4.7, 12.2, 12.7, 13.1, 13.2, 13.3_

  - [x] 7.7 Create the placeholder app and Vite config
    - `vite.config.ts` (React plus the Cloudflare Vite plugin), `index.html`, `src/app/main.tsx` with a one-page placeholder
    - Keep `data/catalog/` and every audio file out of `public/` and out of the client bundle; no `public/` catalog or audio files
    - Add smoke tests in `tests/worker/config.test.ts`: binding names, cron `0 12 * * *`, run-first patterns, no `domains`, no `wrangler.*` file, `public/` empty or absent, nothing under `src/app/` mentions `data/catalog`, no script contains `cf deploy`
    - _Requirements: 12.1, 12.5, 12.6, 12.8, 12.9, 12.10, 12.12_

  - [x] 7.8 Write route tests for the Catalog_API
    - Run in workerd with local D1 and R2: crate names and counts, arriving shape without `stems`, mild note, bio present and absent, 400s, 405s with `no-store`, search, arrivals, unknown crate, a stale stored result set to `cleared` for a locked side is not served, hidden and unknown ids give identical Refusals
    - _Requirements: 5.5, 5.6, 5.8, 5.9, 5.10, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14, 8.15, 8.16_

  - [x] 7.9 Write route tests for audio and provenance
    - Audio: default `mp3`, 200, 206 with `Content-Range`, 416, HEAD parity with GET, 405 without D1 or R2 access, R2 failure, size mismatch, withheld stem, bad kind and format
    - Provenance: text and JSON, `us=confirmed` required, hidden with no `us` gives the Refusal (not 400), cleared with no `us` gives 400, locked gives the Refusal, mild content note included
    - _Requirements: 9.1, 9.2, 9.3, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12, 9.14, 9.15, 9.16, 9.17, 9.18, 10.1, 10.2, 10.8, 10.9, 10.10, 10.11_

  - [x] 7.10 Write integration tests showing routes call the Policy
    - Create `tests/worker/policy-integration.test.ts` with IT-1 to IT-7: IT-1 Catalog_API (stand-in `decideRecordPage` refusing; `assessDisc` called with the stored disc and injected date; listings empty under a refusing `listing` decision), IT-2 hidden record absent everywhere, IT-3 Audio_Route (`decideAudio` refuses, R2 `get` never called, GET and HEAD), IT-4 Provenance_Route (`decideProvenance` refuses, no 400), IT-5 Unlock_Job (`decideUnlock` skip writes nothing; update writes the Policy's result), IT-6 throwing Policy gives the Refusal on every route, IT-7 scripts' cores (`decidePublish` refusing stores nothing, `decideQueue` refusing gives empty lists, importer counts come from `assessDisc`)
    - _Requirements: 4.5, 4.7, 14.5_

  - [x] 7.11 Write property test for refused requests
    - Create `tests/catalog/P12-refused-identical.property.test.ts`
    - **Property 4: P12 - Locked, hidden, pending and withdrawn records are refused**
    - Requirement tags: R5.2, R5.4
    - Runs in workerd with local D1 and R2: seed the generated state through the row encoders, call `createWorker(deps).fetch` with an injected 12:00 UTC clock; every audio request (GET and HEAD, every kind and format, with and without Range) and every provenance request (with and without `us=confirmed`) for locked, withdrawn, `serious`, `pending`, invalid-rating, withheld-stem and unknown ids is identical to the single Refusal (HEAD: same status and headers, no body)
    - Generators: Store state, Date; at least 100 iterations
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.10, 9.13, 9.18, 10.9, 10.10**

- [x] 8. Checkpoint - Worker
  - From PowerShell run `npm run typecheck`, `npm run test:rights` and `npm run test:catalog`
  - Ensure all tests pass, ask the user if questions arise.
  - Make one local commit. Do not push.

- [x] 9. Scripts and `cf` ports
  - [x] 9.1 Implement `cf-ports.ts`
    - Only after 1.2 is complete: `src/catalog/cli/cf-ports.ts` with `buildCfCommand` (one function holding every argument, adding `--local` unless `--remote` was given), `SqlPort` and `ObjectPort` over the `cf` CLI started without a shell (resolve the `cf` bin script and run it with `process.execPath`), arguments passed as an array, one statement group per call under 20,000 characters
    - Write no `sql-literal.ts` and put no data value into SQL text: bind every value as a text parameter and convert it in the SQL (`CAST(?n AS INTEGER)` for integers); for a null write the fixed keyword `NULL` in place of the placeholder
    - Before writing the file, find which local database `cf dev` binds `DB` to, and use one fixed identifier for both migrations and queries. If that needs an `id` in `cloudflare.config.ts`, stop and ask the owner
    - Write no code that creates a Cloudflare resource or passes `--remote` by default
    - _Requirements: 2.14, 6.16, 7.6, 12.14, 12.15, 12.16, 12.18_

  - [x] 9.2 Implement the three script entry points and npm scripts
    - `src/catalog/cli/import.ts` (reads and parses the file, validates, reads bios, reads existing state, computes the US_Wide_Date, runs `importCatalog`, prints counts, exits 1 on validation errors, blocked withdraw, null date or JSON syntax error; flags `--remote`, `--withdraw-missing`)
    - `src/catalog/cli/publish.ts` (reads the manifest and local files, prints refused files with reasons, exits 1 if any were refused)
    - `src/catalog/cli/queue.ts` (writes `pipeline/queue.json`)
    - Add to `package.json`: `catalog:import`, `catalog:publish`, `catalog:queue` using `tsx`, runnable in PowerShell 7
    - _Requirements: 2.8, 2.13, 2.14, 2.15, 6.13, 6.14, 6.16, 7.1, 7.6, 12.10, 12.11_

  - [x] 9.3 Write tests for the CLI adapters
    - Run in the Node project: `buildCfCommand` pins every argument, appends `--local` unless `--remote`, and never builds a `--remote` command by default; flag parsing for `--remote` and `--withdraw-missing`; exit codes for validation error, blocked withdraw and refused publish file; a test that no data value appears in the SQL text of any built command
    - _Requirements: 2.14, 2.15, 6.14, 6.16, 7.6_

- [x] 10. Fixture cross-check
  - [x] 10.1 Write the fixture verdict test
    - Create `tests/catalog/fixture-verdicts.test.ts` (workerd). Import `data/catalog/launch-catalog.json` and `tests/catalog/fixtures/expected-verdicts.json` with Vite JSON imports; neither is opened for writing and the test has no update or snapshot mode
    - Validate the catalog and run `importCatalog` into local D1 for `2026-11-14` and for `2027-01-01`; also check `usWideDate(Date.UTC(2027, 0, 1, 12))` is `2027-01-01` and `usWideDate(Date.UTC(2027, 0, 1, 11, 59))` is `2026-12-31`
    - For each date compare every Side's status, lock reason (null means cleared), free-on date (`YYYY-MM-DD` or null) and `shop` value, deriving `shop` through `policy.assessDisc`: "in the shop" is cleared and Visible; "arriving YYYY-MM-DD" is Arriving with that free-on date; "pending review" is rating `pending`; "hidden" is rating `serious`; "not listed (<reason>)" is Visible and locked with no Known_Free_On with that lock reason. The fixture writes a plain "not listed", which matches any lock reason, because the lock reason is compared separately
    - Collect every difference as `{ side, date, field, expected, actual }`, including sides missing from either file; print all of them as a table with the line "Both the rights rules and the fixture can be wrong. The owner decides which reading is right; this test changes neither." and fail with `expect(differences).toEqual([])`
    - If differences appear, stop and show the owner the full list; change neither the rules nor the fixture
    - _Requirements: 14.7, 14.8, 14.9, 14.10, 14.11_

- [x] 11. Continuous integration
  - [x] 11.1 Run catalog tests in CI beside rights tests
    - Extend `.github/workflows/rights-tests.yml` with a step `npm run test:catalog` after the rights step, or add a sibling `.github/workflows/catalog-tests.yml` with the same setup (checkout, Node 22, `npm ci`, `npm run typecheck`, `npm run test:rights`, `npm run test:catalog`) on every push and pull request
    - No step runs `cf deploy`, any `--remote` command, or anything needing credentials
    - _Requirements: 14.3, 14.4, 14.6_

- [x] 12. Final checkpoint - Everything green
  - From PowerShell run `npm run typecheck`, `npm run test:rights` and `npm run test:catalog`
  - Confirm `git status` shows no change under `src/rights/` or `tests/rights/`, no Wrangler file, and no `domains` in `cloudflare.config.ts`
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 12.9, 12.12, 12.13, 14.14_

- [x] 13. Final commit
  - [x] 13.1 Commit the remaining changes
    - Each earlier checkpoint already made its own local commit. Review `git status` and `git diff --stat`, then stage the remaining changes (including `.kiro/specs/catalog-api/`) and make one commit with a plain message
    - Do not push
    - _Requirements: 12.12, 12.13_

## Notes

- No task is optional: every test in the design is a required task, and no `*` marker is used.
- Each task references specific requirements for traceability. Property tasks carry their design property number, P-ID, requirement tags and environment (pure or workerd).
- Pure tests run in the Node Vitest project. Tests needing D1 or R2 run in the workerd project through `@cloudflare/vitest-plugin`.
- Checkpoints run `npm run typecheck`, `npm run test:rights` and `npm run test:catalog` from PowerShell.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.4"] },
    { "id": 4, "tasks": ["3.1"] },
    { "id": 5, "tasks": ["3.2", "3.3", "3.5", "3.7"] },
    { "id": 6, "tasks": ["3.4", "3.6", "3.8", "3.9", "3.11"] },
    { "id": 7, "tasks": ["3.10", "3.12"] },
    { "id": 8, "tasks": ["5.1", "5.3"] },
    { "id": 9, "tasks": ["5.2", "5.4"] },
    { "id": 10, "tasks": ["5.5", "5.9", "5.13", "5.15"] },
    { "id": 11, "tasks": ["5.6", "5.7", "5.8", "5.10", "5.11", "5.12", "5.14", "5.16", "5.17"] },
    { "id": 12, "tasks": ["7.1"] },
    { "id": 13, "tasks": ["7.2", "7.3", "7.4", "7.5"] },
    { "id": 14, "tasks": ["7.6", "7.7"] },
    { "id": 15, "tasks": ["7.8", "7.9", "7.10", "7.11"] },
    { "id": 16, "tasks": ["9.1"] },
    { "id": 17, "tasks": ["9.2"] },
    { "id": 18, "tasks": ["9.3", "10.1"] },
    { "id": 19, "tasks": ["11.1"] },
    { "id": 20, "tasks": ["13.1"] }
  ]
}
```
