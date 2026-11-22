# Requirements Document

## Introduction

The catalog API is the shop's backend on Cloudflare. A single Worker serves the React app (Vite) as static assets, the read-only JSON API, the gated audio, and a daily Cron Trigger. D1 holds the catalog, rights evidence and gate results. A private R2 bucket holds originals and stems. Three npm scripts feed the system: an importer for the launch catalog (`data/catalog/launch-catalog.json`), a publisher for audio files, and a queue writer for the overnight audio pipeline.

The rights gate (`src/rights/`) is used as it is: this spec imports `evaluate`, `evaluateDisc` and `usWideDate` from `src/rights/index.ts` and changes nothing in `src/rights/` or `tests/rights/`. If the gate turns out to need a change, work stops and the owner is told.

Every allow-or-refuse decision lives in one pure module, `src/catalog/policy.ts`, which does no I/O. Routes and scripts call it, property tests target it, and a few integration tests prove that the routes use it. The system fails closed: an error, a missing row or an unexpected value means refuse.

This spec defines the following requirement tags, which are kept in the criterion text and in the property headings:

- R1.1, R1.5, R1.6: ingestion, the daily gate re-run, and disc-level issue dates.
- R2.1 to R2.6: originals, the content screen, credit and bio.
- R3.5: stem provenance.
- R4.1, R4.2, R4.6: crate listing, Range streaming, and arriving records.
- R5.1 to R5.4: provenance file, export refusal, US-use confirmation, audio refusal.

The domain rules are in `.kiro/steering/rights-rules.md` and `respect.md`. The rights-gate spec defines its own R1.x tags for gate internals; in this spec the tags above refer to the shop-level requirements.

Out of scope: the screens (the record-shop spec), the audio pipeline itself, MCP tools, deployment, and domains. This spec adds no Wrangler config file, never runs `cf deploy`, and never runs any command with `--remote`.

DECISION (recorded): `@cloudflare/vitest-plugin` has the peer range `"vitest": "^4.1.0 || ^5.0.0"`, so it accepts the repo's current Vitest 5.1.0. Vitest stays at 5.1.0 and its version is not changed. The Worker tests use `@cloudflare/vitest-plugin`, pinned exactly (no caret), running in workerd against real local D1 and R2. The rights tests must pass unedited, with no changes to `tests/rights/` or `src/rights/`. If any rights test would need a change, work stops and the owner is told before anything else is done.

## Glossary

- **Worker**: The single Cloudflare Worker that serves static assets, `/api/*`, `/audio/*`, `/mcp` and the scheduled handler.
- **Policy**: The pure module `src/catalog/policy.ts`. It takes stored data and a US-wide date and returns allow or refuse decisions. It performs no I/O.
- **Catalog_File**: A JSON file in the `gramophantom-catalog/1` format, such as `data/catalog/launch-catalog.json`.
- **Catalog_Validator**: The code that checks a Catalog_File against the schema before any write.
- **Catalog_Importer**: The `catalog:import` script. It takes the optional flags `--remote` and `--withdraw-missing`.
- **Publisher**: The `catalog:publish` script.
- **Manifest**: A JSON file in the `gramophantom-manifest/1` format that lists the audio files to publish.
- **Queue_Writer**: The `catalog:queue` script, which writes `pipeline/queue.json`.
- **Catalog_API**: The Worker's read-only JSON routes under `/api/*`.
- **Audio_Route**: The Worker route `GET /audio/:id/:kind`.
- **Provenance_Route**: The Worker route `GET /api/records/:id/provenance`.
- **Provenance_Builder**: The code that renders the provenance file from stored data and a gate result.
- **Unlock_Job**: The Worker's scheduled handler that re-runs the gate on locked sides.
- **Side**: One side of a disc, the unit that the gate evaluates and that the shop lists as a record. The terms "record" and "side" mean the same thing in this spec.
- **Disc**: A physical record with one or two Sides that share the disc's issue year, catalog number and US-issue fact.
- **US_Wide_Date**: The value of `usWideDate(Date.now())`, the latest calendar date that has begun in every US time zone.
- **Gate_Result**: The `GateResult` object that the rights gate returns.
- **Stored_Result**: The latest Gate_Result for a Side as stored in D1, together with the US_Wide_Date it was evaluated for.
- **Rating**: A content-screen value: `none`, `mild`, `serious` or `pending`. Only a person sets or changes a Rating.
- **Withdrawn**: The state of a Side that is in D1 but missing from the most recently imported Catalog_File.
- **Hidden**: The state of a Side whose Rating is `serious` or `pending`, or that is Withdrawn.
- **Visible**: The state of a Side that is not Hidden.
- **Listable**: A Side that is Visible and either `cleared`, or `locked` with a known free-on date.
- **Arriving**: A Listable Side whose Gate_Result is `locked` with a free-on date.
- **Known_Free_On**: A free-on date in a Gate_Result with `lockReason` of `recording-term-running` or `song-term-running`.
- **Stem**: An audio file of kind `original`, `clean`, `dust`, `voice`, `band` or `instrument-<name>`, in format `wav` or `mp3`.
- **Published_Stem**: A Stem row with status `published`. A Stem row with status `withheld` is not served.
- **Refusal**: The single uniform response for any refused request: HTTP 404 with an identical body, whatever the reason.
- **Crate**: One of `blues`, `hot-jazz`, `dance-band`, `old-time` or `stage-and-parlor`.
- **Archive_Credit**: The text "UCSB Library, Discography of American Historical Recordings" with a link to the Side's source URL.
- **Fixture_Verdicts**: The file `tests/catalog/fixtures/expected-verdicts.json`, an independent reading of the rules for every Side on 2026-11-14 and 2027-01-01.

## Requirements

### Requirement 1: Catalog file validation

**User Story:** As the shop owner, I want a malformed catalog file rejected as a whole, so that bad data never reaches the database.

#### Acceptance Criteria

1. WHEN the Catalog_Validator receives a Catalog_File, THE Catalog_Validator SHALL check the whole file against the schema before any write to D1.
2. IF the Catalog_File has any schema error, THEN THE Catalog_Validator SHALL refuse the whole file, report every error with its JSON path, and cause no write to D1.
3. IF a confidence value is anything other than exactly the string `high`, `medium` or `low` (case-sensitive), THEN THE Catalog_Validator SHALL report a schema error.
4. IF a year is not a whole number from 1800 to 2100 inclusive, THEN THE Catalog_Validator SHALL report a schema error. This applies to the issue year, the song rights year, and the year inside a version registration.
5. IF a `versionRegistration` value is neither `null` nor an object of the form `{"year": N}`, THEN THE Catalog_Validator SHALL report a schema error.
6. IF a content Rating is not `none`, `mild`, `serious` or `pending`, or a crate is not one of the five Crates, THEN THE Catalog_Validator SHALL report a schema error.
7. IF two discs, two sides, or a disc and a side share the same `id`, THEN THE Catalog_Validator SHALL report a schema error.
8. IF a disc lists no sides or more than two sides, THEN THE Catalog_Validator SHALL report a schema error.
9. IF the `format` field is not `gramophantom-catalog/1`, THEN THE Catalog_Validator SHALL refuse the file.
10. WHERE a fact in the Catalog_File is `null`, THE Catalog_Validator SHALL accept the fact as "not researched" and pass it to the gate as missing.

### Requirement 2: Catalog import and gate evaluation

**User Story:** As the shop owner, I want the launch catalog imported and evaluated against today's date, so that D1 always holds the facts and the latest gate result for every side.

#### Acceptance Criteria

1. (R1.1) WHEN the Catalog_Importer imports a valid Catalog_File, THE Catalog_Importer SHALL store for each Side its issue year, catalog number, source URL and the song's rights year, each exactly as given and with its confidence.
2. WHEN the Catalog_Importer imports a valid Catalog_File, THE Catalog_Importer SHALL store for each Side all issue evidence, song evidence, issue notes, US-issue notes and song notes, sleeve details (title, performers, personnel, label, matrix, recorded date, vocal flag), crate, credit, Rating and content note.
3. (R1.6) WHEN a Disc lists two Sides, THE Catalog_Importer SHALL evaluate the Disc with `evaluateDisc`, so that the Disc's issue year, catalog number and US-issue fact apply to both Sides.
4. WHEN a Disc lists one Side, THE Catalog_Importer SHALL evaluate that Side with `evaluate` using the Disc's issue year, catalog number and US-issue fact.
5. WHEN the Catalog_Importer evaluates a Side, THE Catalog_Importer SHALL use the US_Wide_Date and store the Gate_Result's status, recording rule and end date, song rule and end date, lock reason, free-on date and reason, together with the date evaluated.
6. WHEN the Catalog_Importer imports a file whose Sides already exist in D1, THE Catalog_Importer SHALL upsert each Side by its `id`.
7. WHEN the Catalog_Importer imports the same Catalog_File twice on the same US_Wide_Date, THE Catalog_Importer SHALL leave D1 unchanged by the second import.
8. WHEN the Catalog_Importer imports a file and the `--withdraw-missing` flag is given, THE Catalog_Importer SHALL mark as Withdrawn every Side that is in D1 and missing from that file. The flag is required because a partial file, such as a single-record research file, must not mark the rest of the shop Withdrawn.
9. WHEN a Withdrawn Side appears again in an imported Catalog_File, THE Catalog_Importer SHALL clear its Withdrawn state.
10. WHEN a bio file `data/catalog/bios/<side id>.md` has front matter `approved: true`, THE Catalog_Importer SHALL store its text and its `sources` URLs with the Side.
11. IF a bio file has `approved` set to anything other than `true`, has no front matter, or cannot be parsed, THEN THE Catalog_Importer SHALL store no bio for that Side and SHALL import the Side with its credit alone.
12. IF a bio is approved but has no source URL, THEN THE Catalog_Importer SHALL store no bio for that Side.
13. WHEN the Catalog_Importer finishes, THE Catalog_Importer SHALL print the counts of Sides inserted, updated, unchanged and withdrawn, and the counts of cleared and locked Sides.
14. THE Catalog_Importer SHALL write to the local D1 database unless the `--remote` flag is given.
15. IF an import would mark any Side Withdrawn and the `--withdraw-missing` flag was not given, THEN THE Catalog_Importer SHALL print the Sides it would withdraw, write nothing to D1, and exit with code 1.
16. (R1.1) WHEN the Catalog_Importer stores a gate fact, THE Catalog_Importer SHALL map every boolean and null explicitly, so that a stored fact read back from D1 equals the fact in the Catalog_File: `null` stays `null`, `false` stays `false`, `true` stays `true`, and each confidence is unchanged.

### Requirement 3: D1 storage

**User Story:** As the shop owner, I want a D1 schema that holds everything the Worker needs, so that no request depends on anything outside D1 and R2.

#### Acceptance Criteria

1. THE System SHALL define the D1 schema through migrations in `migrations/`.
2. THE System SHALL store for each Side every gate fact with its confidence exactly as imported, including facts that are `null`.
3. THE System SHALL store for each Stem its Side, kind, format (`wav` or `mp3`), R2 key of the form `<side id>/<kind>.<format>`, byte count, SHA-256, duration, source URL, model, model version, settings, quality scores, and status (`published` or `withheld`).
4. THE System SHALL provide Stem columns for a tempo map, key and loop points, left empty until the pipeline fills them.
5. THE System SHALL store one row per unlock run in an unlock-run log.
6. THE System SHALL enforce a unique `(side, kind, format)` on Stems.
7. IF a stored value is outside its allowed set (for example a confidence other than `high`, `medium` or `low`, or a Rating outside the four values), THEN THE Policy SHALL treat the Side as refused.

### Requirement 4: Policy module

**User Story:** As the shop owner, I want every allow-or-refuse decision in one pure module, so that one place can be tested and trusted.

#### Acceptance Criteria

1. THE Policy SHALL perform no I/O: no database call, no R2 call, no network call, no file access and no clock read.
2. THE Policy SHALL take the evaluation date as an argument.
3. THE Policy SHALL decide, for a stored Side and a Gate_Result, whether the Side is Visible, Listable, Arriving, and whether its audio and provenance file may be served.
4. THE Policy SHALL decide whether the Publisher accepts or refuses each Manifest file, and SHALL return the refusal reason.
5. THE Catalog_API, Audio_Route, Provenance_Route, Unlock_Job, Catalog_Importer, Publisher and Queue_Writer SHALL call the Policy for every allow-or-refuse decision.
6. IF the input to the Policy is missing, malformed or holds an unexpected value, THEN THE Policy SHALL return a refusal.
7. IF the Policy throws, THEN THE caller SHALL treat the result as a refusal.
8. THE Policy SHALL refuse every request for a Side whose Rating is `serious`, `pending` or any value outside the four allowed values.
9. THE Policy SHALL refuse every request for a Withdrawn Side.

### Requirement 5: Visibility and the content screen

**User Story:** As the shop owner, I want records that have not passed the content screen to behave as if they do not exist, so that nothing sensitive is shown before a person has reviewed it.

#### Acceptance Criteria

1. WHEN a Side has Rating `none` or `mild`, THE Policy SHALL treat the Side as Visible.
2. (R2.2) WHEN a Side has Rating `serious`, THE Catalog_API, Audio_Route, Provenance_Route and the `/mcp` route SHALL answer every request about that Side as if the Side did not exist, including listings, search results, lookups, audio, provenance and exports.
3. (R2.6) IF a Side's content review is unfinished (Rating `pending`), THEN THE Policy SHALL treat the Side exactly as a Side with Rating `serious`.
4. WHEN a Side is Withdrawn, THE Policy SHALL treat the Side exactly as a Side with Rating `serious`.
5. (R2.4) WHEN a Visible Side has Rating `mild`, THE Catalog_API SHALL include the Side's content note in the record response, and THE Provenance_Builder SHALL include the content note in the provenance file.
6. WHEN a Side has Rating `none`, THE Catalog_API SHALL include no content note.
7. THE Importer SHALL take a Rating only from the Catalog_File, and THE System SHALL provide no route or script that sets or changes a Rating by any other means.
8. (R2.3) WHEN the Catalog_API returns a Visible record, THE Catalog_API SHALL include the record's credit and Archive_Credit.
9. (R2.3) WHERE a Visible record has an approved bio, THE Catalog_API SHALL include the bio text and its source links.
10. IF a Visible record has no approved bio, THEN THE Catalog_API SHALL return the credit alone and no bio field text.

### Requirement 6: Publisher

**User Story:** As the shop owner, I want audio files uploaded only when they are verified and allowed, so that R2 holds exactly what the shop may serve and nothing unrecorded.

#### Acceptance Criteria

1. WHEN the Publisher receives a Manifest, THE Publisher SHALL validate that its `format` is `gramophantom-manifest/1` and that every file lists the 13 required fields (side, kind, format, path, sha256, bytes, kbps, sourceUrl, model, version, settings, quality and status) and may list the four optional fields `tempoMap`, `musicalKey`, `loopPoints` and `durationSec`, and THE Publisher SHALL refuse any other field with the reason `bad-file-field`.

    Amendment note: this rule comes from the pipeline spec (Requirement 16). The optional fields are bounded as follows, and a `null` or wrong-type value is refused: `tempoMap` is an object with `medianBpm` (finite, greater than 0, at most 400) and `beats` (2 to 20,000 finite, non-negative, strictly increasing numbers); `musicalKey` is a string of 1 to 64 characters that is not only whitespace; `loopPoints` is 1 to 16 objects, each with finite `startSec` and `endSec` where 0 <= `startSec` < `endSec`; `durationSec` is finite, greater than 0 and at most 3600.
2. IF the Manifest `format` is not `gramophantom-manifest/1`, THEN THE Publisher SHALL refuse the whole Manifest.
3. WHEN the Publisher processes a file, THE Publisher SHALL read the local file at `path` and compare its SHA-256 and byte count with the Manifest's `sha256` and `bytes`.
4. (R2.1) WHEN the Publisher accepts a file, THE Publisher SHALL upload the bytes unchanged to R2 under the key `<side id>/<kind>.<format>` and SHALL store the SHA-256, byte count and source URL in the Stem row.
5. IF a file's computed SHA-256 or byte count differs from the Manifest, or the file cannot be read, THEN THE Publisher SHALL refuse the file.
6. IF a file's Side is Hidden, has Rating `pending`, is Withdrawn, is unknown to D1, or is `locked` with no Known_Free_On, THEN THE Publisher SHALL refuse the file.
7. (R3.5) IF a file with status `published` has no model or no version, THEN THE Publisher SHALL refuse the file.
8. (R3.5) WHEN the Publisher accepts a file, THE Publisher SHALL store the model, version, settings and quality scores in the Stem row.
9. WHERE a file's kind is `original`, THE Publisher SHALL accept `{}` as settings and `null` as quality.
10. WHERE a file's Side is `locked` with a Known_Free_On, THE Publisher SHALL accept the file, so that the audio exists before the record arrives.
11. IF a file's kind, format or status is outside the allowed values, THEN THE Publisher SHALL refuse the file.
12. WHEN the Publisher refuses a file, THE Publisher SHALL skip that file and continue with the rest.
13. WHEN the Publisher finishes, THE Publisher SHALL list each refused file with its reason.
14. IF the Publisher refused one or more files, THEN THE Publisher SHALL exit with code 1.
15. WHEN the Publisher is run again with the same Manifest, THE Publisher SHALL leave R2 and D1 unchanged.
16. THE Publisher SHALL write to the local D1 database and the local R2 bucket unless the `--remote` flag is given.

### Requirement 7: Queue writer

**User Story:** As the shop owner, I want the overnight pipeline to get a work list from the catalog, so that the pipeline only processes records the catalog allows.

#### Acceptance Criteria

1. WHEN the Queue_Writer runs, THE Queue_Writer SHALL write `pipeline/queue.json`.
2. THE Queue_Writer SHALL list every Side that is `cleared`, Visible, and has no Stem row of kind `voice` or `band` in any status, together with the Side's id, credit, source URL and the original's R2 key.
3. THE Queue_Writer SHALL list every non-Withdrawn Side that has the vocal flag set and Rating `pending`, marked as needing a transcript for the content screen.
4. THE Queue_Writer SHALL NOT list any Side that is Withdrawn, has Rating `serious`, or is `locked`, except for the transcript list in criterion 3.
5. THE Queue_Writer SHALL write the list in a stable order, so that running the Queue_Writer twice on unchanged data produces identical file bytes.
6. THE Queue_Writer SHALL read the local D1 database unless the `--remote` flag is given.

### Requirement 8: Catalog API

**User Story:** As the front end, I want read-only JSON routes, so that the app reads everything through the Worker and nothing else.

#### Acceptance Criteria

1. THE Catalog_API SHALL accept only `GET` requests and SHALL need no account or login.
2. IF a request to `/api/*` uses a method other than `GET`, THEN THE Catalog_API SHALL answer with HTTP 405.
3. (R4.1) WHEN a client requests `GET /api/crates`, THE Catalog_API SHALL list the five Crates with the count of Listable records in each.
4. (R4.1) WHEN a client requests `GET /api/crates/:crate`, THE Catalog_API SHALL list that Crate's Listable records, each with artist, title, year, style, id and status. The style is the Crate's display name: `blues` is "Blues", `hot-jazz` is "Hot Jazz", `dance-band` is "Dance Band", `old-time` is "Old-Time" and `stage-and-parlor` is "Stage and Parlor".
5. IF the `:crate` value is not one of the five Crates, THEN THE Catalog_API SHALL answer with a Refusal.
6. WHEN a client requests `GET /api/records/:id` for a Listable record, THE Catalog_API SHALL return the sleeve details (title, performers, personnel, year, label name as plain text, catalog number, recorded date, crate), credit, Archive_Credit, evidence with its notes, the Stored_Result's rule and free-on date, and the Published_Stems of a `cleared` record.
7. (R4.6) WHEN a Listable record is Arriving, THE Catalog_API SHALL list it as arriving on its free-on date, with no audio and no Stem list.
8. IF a record is locked with no Known_Free_On (missing, uncertain, foreign or out-of-scope), THEN THE Catalog_API SHALL leave it out of every listing and SHALL answer its record page with HTTP 404.
9. IF a record is Hidden or does not exist, THEN THE Catalog_API SHALL answer `GET /api/records/:id` with a Refusal that is identical to the Refusal for an unknown id.
10. WHEN a client requests `GET /api/search?q=`, THE Catalog_API SHALL return the Listable records whose title, performers or personnel contain the query, ignoring letter case.
11. IF the `q` parameter is missing, empty, or longer than 100 characters, THEN THE Catalog_API SHALL answer with HTTP 400.
12. (R1.5) WHEN a client requests `GET /api/arrivals?year=YYYY`, THE Catalog_API SHALL return the Listable records whose free-on date is January 1 of that year.
13. IF the `year` parameter is not a whole number from 1800 to 2100, THEN THE Catalog_API SHALL answer with HTTP 400.
14. WHEN the Catalog_API answers a request for a record, THE Catalog_API SHALL re-run the gate on the stored facts for the US_Wide_Date and use that result in place of the Stored_Result.
15. THE Catalog_API SHALL show each evidence notes field together with the evidence it explains.
16. IF any step of a Catalog_API request raises an error, THEN THE Catalog_API SHALL answer with a Refusal and SHALL expose no internal detail.
17. (R4.1) THE Catalog_API SHALL include the Crate's display name, as defined in criterion 4, in the response of `GET /api/crates` and of `GET /api/crates/:crate`.

### Requirement 9: Gated audio

**User Story:** As a producer, I want the needle drop to start fast, and as the shop owner I want no audio to leave the Worker unless the checks pass, so that locked and hidden records stay locked and hidden.

#### Acceptance Criteria

1. (R5.4) WHEN a client requests `GET /audio/:id/:kind`, THE Audio_Route SHALL, before sending any byte, re-run the gate on the stored facts for the US_Wide_Date and check the Side's visibility through the Policy.
2. (R5.4) IF the Side is locked or Hidden, THEN THE Audio_Route SHALL refuse the request with a Refusal.
3. IF the Side is Pending, Withdrawn, unknown or has a Stem with status `withheld` for the requested kind and format, THEN THE Audio_Route SHALL answer with the same Refusal as every other refused request.
4. WHEN both the gate and the Policy allow the request, THE Audio_Route SHALL stream the requested Published_Stem from R2.
5. WHERE the `format` parameter is absent, THE Audio_Route SHALL serve format `mp3`.
6. IF the `format` parameter is neither `mp3` nor `wav`, or the `kind` is not a valid Stem kind, THEN THE Audio_Route SHALL answer with a Refusal.
7. (R4.2) WHEN a request carries a `Range` header, THE Audio_Route SHALL answer with HTTP 206, a `Content-Range` header and only the requested bytes.
8. (R4.2) THE Audio_Route SHALL send `Accept-Ranges: bytes` on every successful response.
9. IF a Range request cannot be satisfied for an allowed Stem, THEN THE Audio_Route SHALL answer with HTTP 416.
10. THE Audio_Route SHALL send `Cache-Control: no-store` on every response, including refusals and HTTP 405 responses.
11. IF the R2 object is missing or its read fails, THEN THE Audio_Route SHALL answer with a Refusal.
12. IF any step of an Audio_Route request raises an error, THEN THE Audio_Route SHALL answer with a Refusal.
13. THE Audio_Route SHALL give a Refusal to a GET request the same status, headers and body for every refusal reason.
14. THE Audio_Route SHALL accept only the methods GET and HEAD.
15. IF a request to `/audio/*` uses a method other than GET or HEAD, THEN THE Audio_Route SHALL answer with HTTP 405 and `Cache-Control: no-store`, whatever the Side's state, without consulting D1 or R2.
16. WHEN the Audio_Route receives a HEAD request, THE Audio_Route SHALL run the same gate and Policy checks as for GET before answering.
17. WHEN the Audio_Route allows a HEAD request, THE Audio_Route SHALL send the same status and headers as the matching GET request, including `Content-Length`, `Accept-Ranges`, `Cache-Control: no-store` and, for a Range request, `Content-Range`, and SHALL send no body.
18. IF the Audio_Route refuses a HEAD request, THEN THE Audio_Route SHALL answer with the same status and headers as a refused GET request, for every refusal reason, and SHALL send no body.

### Requirement 10: Provenance file

**User Story:** As a producer, I want a provenance file with every export, so that I can show where the record came from and why it is free.

#### Acceptance Criteria

1. (R5.1) WHEN a client requests `GET /api/records/:id/provenance?us=confirmed` for a cleared and Visible record, THE Provenance_Route SHALL return the provenance file as `text/plain`.
2. WHERE the request carries `Accept: application/json`, THE Provenance_Route SHALL return the same provenance data as JSON.
3. (R5.1) THE Provenance_Builder SHALL include: title; performers and players; label and catalog number; recorded date; issue year and its evidence; composers and the song evidence; the rule applied to the recording and to the song, each with its end date; the gate's reason; the date evaluated; and the Stem list.
4. (R5.1) THE Provenance_Builder SHALL include for each Published_Stem its kind, format, model, version and settings.
5. (R5.1) THE Provenance_Builder SHALL include the transfer credit "UCSB Library, Discography of American Historical Recordings" with the Side's source link, and the artist credit.
6. THE Provenance_Builder SHALL end the file with the note: "Public domain in the United States as of <date> under the rules above. Other countries may still protect the song. This is our reading of US law, not legal advice.", where `<date>` is the date evaluated.
7. (R2.4) WHERE the Side's Rating is `mild`, THE Provenance_Builder SHALL include the content note.
8. (R5.3) IF the request does not carry `us=confirmed`, THEN THE Provenance_Route SHALL refuse the request with HTTP 400, after the checks in criteria 9 and 10 have passed.
9. (R5.2) IF the record is locked, THEN THE Provenance_Route SHALL refuse the request with a Refusal.
10. IF the record is Hidden, Pending, Withdrawn or unknown, THEN THE Provenance_Route SHALL answer with the same Refusal as for an unknown id, whatever the `us` parameter says.
11. WHEN the Provenance_Route answers, THE Provenance_Route SHALL re-run the gate on the stored facts for the US_Wide_Date, as the Audio_Route does.
12. THE Provenance_Builder SHALL write names and notes exactly as stored, and the provenance file SHALL contain no artist photo, label logo or link to one.

### Requirement 11: Daily unlock

**User Story:** As the shop owner, I want locked records re-checked every day, so that the class of 1926 unlocks at the right moment and a missed run catches up the next day.

#### Acceptance Criteria

1. (R1.5) THE Worker SHALL have a Cron Trigger that runs the Unlock_Job at 12:00 UTC every day.
2. (R1.5) WHEN the Unlock_Job runs, THE Unlock_Job SHALL re-run the gate on every locked Side, including Hidden Sides, for the US_Wide_Date.
3. WHEN the Unlock_Job re-runs the gate on a Side, THE Unlock_Job SHALL re-evaluate a two-sided Disc with `evaluateDisc`, so that both Sides keep the Disc's shared facts.
4. WHEN the Unlock_Job finishes, THE Unlock_Job SHALL store each new Gate_Result with the US_Wide_Date it was evaluated for.
5. WHEN the Unlock_Job finishes, THE Unlock_Job SHALL log the run: the US_Wide_Date, how many Sides were evaluated, how many became cleared, and how many stayed locked.
6. WHEN the Unlock_Job runs twice for the same US_Wide_Date, THE Unlock_Job SHALL leave the stored results and the log unchanged by the second run.
7. IF the Unlock_Job fails on one Side, THEN THE Unlock_Job SHALL leave that Side's Stored_Result unchanged, log the failure, and continue with the other Sides.
8. THE Unlock_Job SHALL leave `cleared` Sides unchanged, because the Audio_Route and Provenance_Route re-run the gate on each request.

### Requirement 12: Worker, static assets and private storage

**User Story:** As the shop owner, I want one Worker serving the app and the API, with the bucket kept private, so that audio and catalog data leave only through the Worker's checks.

#### Acceptance Criteria

1. THE Worker SHALL serve the React app (Vite) as static assets, with a placeholder page until the record-shop spec builds the screens.
2. THE Worker SHALL route `/api/*`, `/audio/*` and `/mcp` to the Worker script before static assets.
3. WHEN a client requests `/mcp` before an MCP server exists, THE Worker SHALL answer with a Refusal.
4. WHERE an MCP server is added later, THE Worker SHALL answer MCP requests only through the Policy.
5. THE System SHALL keep the R2 bucket private, with no `r2.dev` URL, no custom domain on the bucket and no presigned URLs.
6. THE System SHALL keep every file from `data/catalog/` and every audio file out of Vite's `public/` folder and out of the client bundle.
7. THE Worker SHALL provide all catalog data to the app through the Catalog_API.
8. THE System SHALL define the Worker, assets, D1 and R2 bindings and the Cron Trigger in `cloudflare.config.ts`, with no domains in that file.
9. THE System SHALL add no Wrangler config file.
10. THE System SHALL be written in TypeScript in strict mode, and every npm script SHALL run in PowerShell 7 on Windows 11.
11. THE System SHALL provide the npm scripts `catalog:import`, `catalog:publish` and `catalog:queue`.
12. THE System SHALL run no `cf deploy` command and no command with `--remote` as part of this spec's work.
13. THE System SHALL NOT edit any file in `src/rights/` or `tests/rights/`.
14. THE System SHALL confirm every cf command and every `cloudflare.config.ts` field against the installed CLI's own help output (`npx cf <command> --help`) before `cf-ports.ts` or `cloudflare.config.ts` is written.
15. WHERE `cf d1 raw` accepts a file or bound parameters, THE System SHALL use that capability, and THE System SHALL include no SQL-literal helper.
16. IF the cf CLI's local commands cannot do a required job, THEN THE System SHALL stop work and tell the owner, and THE System SHALL NOT substitute Miniflare.
17. THE System SHALL download no file with `Invoke-WebRequest` or `curl`, and SHALL read documentation only through the `web_fetch` tool or the cloudflare-docs MCP search.
18. THE System SHALL create no Cloudflare resource.

### Requirement 13: Fail closed

**User Story:** As the shop owner, I want every error to end in a refusal, so that a bug can never open a locked record.

#### Acceptance Criteria

1. IF a database row is missing, malformed or holds an unexpected value, THEN THE Worker SHALL treat the request as refused.
2. IF a D1 or R2 call fails, THEN THE Worker SHALL treat the request as refused.
3. IF the Worker cannot compute the US_Wide_Date, THEN THE Worker SHALL treat the request as refused.
4. THE Worker SHALL log refusals without any record content beyond the id and the reason category.

### Requirement 14: Tests and CI

**User Story:** As the shop owner, I want the catalog tests to run in CI beside the rights tests, so that a change from any tool, Crew included, has to pass them.

#### Acceptance Criteria

1. THE System SHALL keep all catalog tests under `tests/catalog/` and `tests/worker/`, mirroring `src/`.
2. THE System SHALL write each property test as a fast-check test in `tests/catalog/P<N>-<slug>.property.test.ts`, sharing one set of generators in `tests/catalog/generators.ts`.
3. THE System SHALL provide an npm script `test:catalog` that runs the catalog and Worker tests once, without watch mode.
4. THE System SHALL extend `.github/workflows/rights-tests.yml`, or add a sibling workflow, so that CI runs `test:catalog` beside `test:rights` on every push and pull request.
5. THE System SHALL include integration tests showing that the Catalog_API, Audio_Route, Provenance_Route and Unlock_Job each call the Policy.
6. WHEN the route tests run, THE System SHALL use only local D1 and R2 and make no call to Cloudflare's network.
7. WHEN the Fixture_Verdicts test runs, THE System SHALL import the launch catalog and compare every Side's status, lock reason, free-on date and shop value with the Fixture_Verdicts on 2026-11-14 and on 2027-01-01.
8. IF any Side's status, lock reason, free-on date or shop value differs from the Fixture_Verdicts on either date, THEN THE System SHALL print every difference, and the owner SHALL decide which reading is right before either side changes.
9. WHEN comparing with the Fixture_Verdicts, THE System SHALL treat a null lock reason as `cleared` and a free-on date as `YYYY-MM-DD`.
10. WHEN comparing the Fixture_Verdicts `shop` field, THE System SHALL map each value as follows: "in the shop" means the Side is `cleared` and Visible; "arriving YYYY-MM-DD" means the Side is Arriving with that free-on date on the date compared; "pending review" means the Side's Rating is `pending`; "hidden" means the Side's Rating is `serious`; and "not listed (<reason>)" means the Side is Visible and `locked` with no Known_Free_On, with that lock reason.
11. THE System SHALL write no slur in any test, fixture, commit or note, and SHALL describe it instead.
12. THE System SHALL keep Vitest at version 5.1.0 and SHALL NOT change the Vitest version in `package.json`.
13. THE System SHALL run the Worker tests with `@cloudflare/vitest-plugin`, pinned exactly in `package.json` with no caret or tilde range, in workerd against real local D1 and R2.
14. WHEN the rights tests run, THE System SHALL pass them without any edit to `tests/rights/` or `src/rights/`.
15. IF any rights test would need a change to pass, THEN THE System SHALL stop all further work and tell the owner before doing anything else.

## Property Tests

The following property tests MUST be written using fast-check, each in `tests/catalog/P<N>-<slug>.property.test.ts`. Generators MUST be defined once in `tests/catalog/generators.ts` and shared by all of them. P-IDs continue the numbering of the rights-gate spec and do not collide with it.

### Shared Generators

- **Catalog generator**: Produces Catalog_Files with random Ratings, Crates, one-sided and two-sided Discs, null and non-null gate facts, and all three confidence values.
- **Date generator**: Produces US_Wide_Dates clustered around every December 31 and January 1 from 1990 to 2070, plus uniform random dates in that range.
- **Stem generator**: Produces Manifest files and Stem rows with random kinds, formats, statuses, models, versions and settings, including missing model and version.
- **Store state generator**: Produces an in-memory catalog state with Sides that are Visible, `serious`, `pending` or Withdrawn, and `cleared` or `locked` with and without a free-on date.

### Properties

#### P6 — The stored SHA-256 matches the file bytes (R2.1)

For any file the Publisher accepts, the SHA-256 stored in the Stem row equals the SHA-256 of the file's bytes, and equals the SHA-256 of the object uploaded to R2.

#### P7 — Hidden, pending and withdrawn records never appear (R2.2, R2.6)

For any catalog with hidden, pending or Withdrawn records, no listing, search or arrivals query returns them.

#### P11 — A cleared, visible record's provenance file names its facts (R5.1)

For any cleared, Visible record, the provenance file names the artist, title, issue year, source URL and the rule applied to the recording and to the song.

#### P12 — Locked, hidden, pending and withdrawn records are refused (R5.2, R5.4)

For any locked, hidden, pending or Withdrawn record, every provenance request and every audio request is refused with the same Refusal.

#### P15 — A published stem names its model, version and settings (R3.5)

For any Stem the Publisher marks published, its row names the model, version and settings.

#### P18 — Importing a catalog twice equals importing it once (R1.1)

For any catalog file, importing it twice on the same US_Wide_Date leaves the same catalog in D1 as importing it once.

#### P19 — Running the unlock twice equals running it once (R1.5)

For any catalog and date, running the unlock twice for that date leaves the same results and the same log as running it once.

#### P25 — Stored gate facts round-trip exactly (R1.1)

For any valid Catalog_File, the gate facts read back from D1 for every Side deep-equal the facts in the file, including nulls, `false` values and confidences. The gate result computed from the stored facts equals the gate result computed straight from the file, for any date. SQLite has no boolean type and no way of its own to tell null from false, so a mapping slip there could turn an unknown into a known fact and open a record.
