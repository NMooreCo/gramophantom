# Requirements Document

## Introduction

The rights gate is a pure TypeScript module (`src/rights/`) with no I/O that determines whether a given recording may be downloaded on a given date under US public-domain law. It is shared by the catalog importer (which calls it on ingestion) and the Worker's January 1 cron job (which re-runs it on every locked recording). For each recording and date it returns either `cleared` or `locked`, together with the rule applied and a human-readable reason, because the catalog importer and the export path print both in the provenance file.

The domain rules are defined in `.kiro/steering/rights-rules.md`. All term calculations MUST be derived from the formulas in that document; no cutoff year may be hard-coded.

## Glossary

- **Recording**: A single audio capture identified by a catalog number, an issue year, a US-issue flag, a confidence level, and a reference to its associated Song.
- **Song**: A musical composition identified by the year it was first published or registered in the US, a traditional-tune flag, and a confidence level.
- **Issue Date**: The year a disc was commercially released in the US, established by a catalog number and at least one piece of dated evidence (a release list, a dated advertisement, or a dated catalogue). The month and day are not required.
- **Recording Term**: The copyright protection period that applies to the sound recording itself, computed from its US issue year.
- **Song Term**: The copyright protection period that applies to the underlying composition, computed from the year the song was first published or registered in the US.
- **Cleared**: The status assigned to a recording when both its Recording Term and its Song Term have expired under US law on the requested date.
- **Locked**: The status assigned to a recording when either term has not expired, or when any required rights field is missing, uncertain, or indicates a non-US issue.
- **Confidence**: A three-level rating — `high`, `medium`, or `low` — attached to each rights fact. Only the string `'high'` (exactly, case-sensitive) counts as high confidence; any other value — including `undefined`, `'High'`, `'medium'`, `'low'`, or anything else — is treated as uncertain and causes a `locked` result. Never test for `'medium'` or `'low'` by name; always test `confidence !== 'high'`.
- **Disc**: A physical record that carries exactly two sides (Side A and Side B). Both sides share the same disc issue date.
- **US Time Zone**: Any of the time zones that the United States observes, ranging from UTC−12 (Baker Island / Howland Island) to UTC−5 (Eastern Standard Time). January 1 has begun in every US time zone once it is 12:00 UTC on January 1.
- **Gate Re-run**: A scheduled re-evaluation of every locked recording that is triggered once January 1 has fully arrived across all US time zones.
- **Provenance File**: A structured record stored alongside each cleared recording that contains the source URL, catalog number, issue year, song year, and the rule applied.
- **System**: The rights-gate TypeScript module.

## Requirements

### Requirement 1: Rights Data Ingestion

**User Story:** As a catalog importer, I want to pass all rights-relevant fields into the gate module, so that the gate has complete data to evaluate on any date. (The `src/rights/` module accepts these fields as pure function arguments and performs no I/O; the importer is responsible for storing them.)

#### Acceptance Criteria

1. (R1.1) WHEN the gate module is given a recording, THE System SHALL accept the recording's issue year, catalog number, source URL, and the song's rights year, where the rights year is the EARLIER of the song's first publication year and its first registration year, because the copyright term runs from whichever event came first.
2. THE System SHALL require that every rights fact it receives carries a confidence level of `high`, `medium`, or `low`; the module does not attach or infer confidence levels itself.
3. WHEN a disc with two sides is given to the gate, THE System SHALL apply the same issue year to both sides of that disc.

### Requirement 2: Cleared Status Rules

**User Story:** As a user, I want the gate to apply US public-domain law correctly, so that only recordings whose full copyright has expired are marked cleared.

#### Acceptance Criteria

1. (R1.2) IF the System is asked to evaluate a recording on a given date, THEN THE System SHALL mark the recording `cleared` only when both its Recording Term and its Song Term have ended under the US rules on that date, and SHALL populate `recordingRule`, `songRule`, and `reason` in the result as defined in R1.7.
2. WHEN a recording's issue year is before 1923, THE System SHALL treat the Recording Term as ended on `January 1 of MAX(issue_year + 100, MMA_BASELINE_YEAR)`, where `MMA_BASELINE_YEAR` is a named module constant.
3. WHEN a recording's issue year is between 1923 and 1946 inclusive, THE System SHALL treat the Recording Term as ending on January 1 of (issue year + 101).
4. IF a recording's issue year is after 1946, THEN THE System SHALL mark the recording `locked` and SHALL populate `recordingRule` with `"after-1946"` and `freeOn` set to `null` (no term end is computed for post-1946 recordings), set `lockReason` to `"out-of-scope"`, and populate `reason` in the result as defined in R1.7.
5. IF a song's first US registration or publication year is known and has a `high` confidence level, THEN THE System SHALL treat the Song Term as ending on January 1 of (rights year + 96).
6. IF a song's rights year is absent or its confidence level is not `high`, AND the song is not flagged as traditional at high confidence, THEN THE System SHALL mark the recording `locked`. (This exempts traditional songs from the missing-rights-year lock.)
7. IF the song is flagged traditional at `high` confidence AND no registration covers the specific version on the record (neither as a new song nor as an arrangement), THEN THE System SHALL treat the Song Term as ended.
8. IF a registration covers the specific version on the record (as a new song or as an arrangement), THEN the Song Term ends on the LATER of (song rights year + 96) and (version registration year + 96); for a traditional tune with a version registration, only the registration year applies and the Song Term ends on January 1 of (version registration year + 96). An unknown author alone does not make a song traditional; other people's registered arrangements of the same tune that do not cover this specific version do not count.

### Requirement 3: Locked on Missing or Uncertain Data

**User Story:** As a rights administrator, I want any gap or uncertainty in the data to produce a locked result, so that no protected recording is accidentally cleared.

#### Acceptance Criteria

1. (R1.3) IF any required rights field (issue year, catalog number, source URL, version-registration check, song rights year where applicable, or US-issue flag) is absent or its associated confidence level is not `high`, THEN THE System SHALL mark the recording `locked`.
2. IF a recording's issue year is absent or its confidence level is not `high`, THEN THE System SHALL mark the recording `locked`.
3. IF a recording's song rights year is absent or its confidence level is not `high`, AND the recording is not flagged as a traditional tune, THEN THE System SHALL mark the recording `locked`.
4. IF any required field's confidence level is not exactly `'high'` (the string; case-sensitive), THEN THE System SHALL mark the recording `locked`.
5. IF a recording's catalog number is null, an empty string, or contains only whitespace characters, THEN THE System SHALL mark the recording `locked`.
6. IF a recording's source URL is absent, its confidence level is not `high`, or its value is an empty string or contains only whitespace characters, THEN THE System SHALL mark the recording `locked`.
7. IF a recording's US-issue flag is absent or its confidence level is not `high`, THEN THE System SHALL mark the recording `locked`.
8. IF a recording's version-registration check (`versionRegistration`) has not been performed (outer-null) or its confidence level is not `high`, THEN THE System SHALL mark the recording `locked`.
9. IF any year value (issue year, song rights year, or version-registration year) is a whole number below `EARLIEST_PLAUSIBLE_YEAR` (a named module constant equal to 1800), THEN THE System SHALL mark the recording `locked` with `lockReason: "missing"`. A year below this bound indicates a data-entry error (e.g. a dropped digit: 195 typed for 1950) rather than a genuine historical date.

### Requirement 4: US Scope

**User Story:** As a rights administrator, I want recordings issued outside the US to be locked unconditionally, so that the gate only frees recordings within its legal scope.

#### Acceptance Criteria

1. (R1.4) IF a recording was issued outside the US, THEN THE System SHALL mark it `locked`.
2. IF a recording's US-issue status is unknown, absent, or has a confidence level below `high` on the three-value scale (`low`, `medium`, `high`), THEN THE System SHALL mark it `locked`.
3. IF a recording is not marked `locked` by criteria 1 or 2, THEN THE System SHALL treat it as within scope for further gate evaluation.

### Requirement 5: January 1 Gate Re-run

**User Story:** As a Worker cron job, I want to know the latest calendar date that has begun in every US time zone, so that I can evaluate recordings against the correct date and re-run the gate whenever the year has advanced.

#### Acceptance Criteria

1. (R1.5) THE System SHALL expose a pure function `usWideDate(utcTimestamp: number): { year: number; month: number; day: number }` that returns the latest calendar date that has begun in every US time zone, computed as the calendar date of (utcTimestamp − 12 hours) in UTC.
2. THE System's gate function SHALL accept the evaluation date as an explicit argument; it SHALL NOT read the clock. Callers obtain the correct evaluation date by calling `usWideDate(Date.now())` and passing the result in, keeping the gate pure and testable on any date.
3. THE System SHALL NOT expose `isNewYearWindowOpen` or any fixed re-run window; the decision to re-run belongs to the caller (the record-shop Worker cron), which runs daily and re-runs the gate whenever `usWideDate`'s year is later than the last year it ran.

### Requirement 6: Disc Side Issue Date

**User Story:** As a catalog importer, I want both sides of a disc to share the same issue date, so that the gate produces a consistent verdict for all tracks on a disc.

#### Acceptance Criteria

1. (R1.6) WHEN a disc's issue date is established, THE System SHALL assign the same issue date — comprising year, catalog number, and evidence — to both Side A and Side B of that disc.
2. WHEN the rights gate evaluates a disc, THE System SHALL derive the recording-term verdict for Side A and Side B using the shared disc issue date, producing an identical recording-term verdict for both sides.
3. WHEN the rights gate evaluates a disc, THE System SHALL derive the composition verdict for each side independently using that side's own song public-domain status, such that Side A and Side B may produce different composition verdicts.
4. IF a disc does not have an established issue date, THEN THE System SHALL return a `locked` result with a reason indicating the missing issue date. The gate SHALL never throw or reject; for every input it returns a result.

### Requirement 7: Result Structure and Provenance

**Tag:** R1.7

**User Story:** As a catalog importer and as the export path, I want each gate result to carry structured rule information and a human-readable reason, so that the shop can display "unlocks January 1, 2027" and the provenance file can be printed without re-running the gate.

#### Acceptance Criteria

1. (R1.7) THE System SHALL return a result object with the following fields:
   - `status`: `"cleared"` or `"locked"`
   - `recordingRule`: one of `"pre-1923"`, `"1923-1946"`, or `"after-1946"`, together with a `freeOn` date (the January 1 on which the recording term ends or ended) when that date is computable, or `null` when the issue year is unknown
   - `songRule`: `"song-term"` or `"traditional"`, together with a `freeOn` date (the January 1 on which the song term ends or ended) when computable, or `null` when the rights year is unknown
   - `lockReason` (present only when `status` is `"locked"`): one of `"foreign"`, `"missing"`, `"uncertain"`, `"recording-term-running"`, `"song-term-running"`, or `"out-of-scope"`. When more than one reason applies, THE System SHALL report the first applicable reason in this priority order: `"foreign"`, `"out-of-scope"`, `"missing"`, `"uncertain"`, `"recording-term-running"`, `"song-term-running"`.
   - `freeOn`: the later of `recordingRule.freeOn` and `songRule.freeOn` (a traditional tune with no version registration contributes no song `freeOn`, so `freeOn` equals `recordingRule.freeOn` in that case). Present on `"cleared"` results and on `"locked"` results with `lockReason` `"recording-term-running"` or `"song-term-running"`; absent for `"foreign"`, `"out-of-scope"`, `"missing"`, and `"uncertain"`, because the gate does not know enough to compute a reliable unlock date for those cases.
   - `reason`: a non-empty plain-text string of no more than 500 characters explaining the result
2. WHEN a recording is `cleared`, THE System SHALL populate `recordingRule`, `songRule`, `freeOn`, and `reason` in the result, and SHALL include the source URL, catalog number, issue year, and song rights year.
3. WHEN a recording is `locked`, THE System SHALL populate `lockReason`, `reason`, and whichever of `recordingRule`, `songRule`, `freeOn`, catalog number, issue year, source URL, and song rights year are available.
4. THE System SHALL NOT perform any I/O; callers are responsible for persisting the result.

## Property Tests

The following property tests MUST be written using fast-check. Generators for dates and records MUST be defined once and shared across all property tests.

### Shared Generators

- **Date generator**: Produces dates clustered around every December 31 and January 1 from 1990 to 2070 (±3 days around each boundary), plus uniform random dates in that range.
- **Record generator**: Produces recordings with random combinations of fields blanked (set to absent) or marked as `medium`/`low` confidence to exercise locked paths, as well as fully valid recordings.

### Property Tests

#### P1 — Cleared implies both terms ended (R1.2)

For any record and date, if the gate says `cleared`, then both the Recording Term and the Song Term have ended under the US rules on that date.

#### P2 — Any missing or uncertain field implies locked (R1.3)

For any record with at least one rights field missing or with `confidence !== 'high'` (not exactly the string `'high'`; this includes `undefined`, `'High'`, `'medium'`, `'low'`), the gate says `locked`. Exception: a traditional tune (high-confidence) needs no song rights year, so a null `rightsYear` on a traditional tune is not a missing field for the purpose of this property.

#### P3 — Non-US issue implies locked (R1.4)

For any record whose US-issue flag is `false` or whose US-issue confidence is below `high`, the gate says `locked`.

#### P4 — Monotonicity: cleared on earlier date stays cleared on later date (R1.2)

For any record and two dates d1 ≤ d2, if the gate says `cleared` on d1 then it also says `cleared` on d2.

#### P5 — 1923–1946 boundary at issue year + 101 (R1.2, R1.5)

For any issue year in 1923–1946, given a record with high-confidence data and a song that is free, the gate says `locked` on December 31 of (issue year + 100) and `cleared` on January 1 of (issue year + 101).

#### P14 — Both disc sides share issue date and recording verdict (R1.6)

For any disc, both Side A and Side B receive the same issue date, and their recording-term verdicts are identical.

#### P16 — usWideDate returns UTC−12 calendar date (R1.5)

For any UTC timestamp, `usWideDate` returns the UTC calendar date of (timestamp − 12 hours): for timestamps before 12:00:00 UTC on January 1 it returns December 31 of the prior year, and for timestamps from 12:00:00 UTC on January 1 onward it returns January 1 of the new year.

#### P17 — Gate is total: never throws (R1.6, R1.7)

For any input, including partial or malformed records, the gate returns a result object and never throws.

#### P24 — Song-term boundary at song free-on year (R1.2)

For any fully valid record whose recording term has ended before the song's free-on year, `evaluate` returns `locked` with `lockReason: "song-term-running"` on December 31 of (song free-on year − 1), and `cleared` on January 1 of that free-on year. This property covers three paths: plain song (rightsYear + 96), a later version registration (versionRegistration.value.year + 96), and a traditional tune with a version registration.
