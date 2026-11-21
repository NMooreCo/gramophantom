# Implementation Plan: Rights Gate

## Overview

Implement the `src/rights/` module as a pure TypeScript library with no I/O, no side effects, and no clock reads. The module exposes `evaluate`, `evaluateDisc`, and `usWideDate` through a single public entry point (`index.ts`). Tasks are ordered so each step builds on the last: types first, then the two leaf evaluators, then the orchestrating gate, then the public index, and finally the shared generators and all tests.

## Tasks

- [x] 1. Project setup
    - `devDependencies`: `typescript`, `vitest`, `fast-check` (pinned exact versions: look up the latest stable for each)
    - Scripts:
      - `"typecheck"`: `"tsc --noEmit"`
      - `"test"`: `"vitest --run"`
      - `"test:rights"`: `"vitest --run tests/rights"`
    - `"type": "module"` — required for ESM imports; the Worker and Vite will need this too, so set it now
    - _Requirements: 5.2, 7.4_
  - [x] 1.2 Create `tsconfig.json` with strict settings
    - `strict: true`, `noUncheckedIndexedAccess: true`, `skipLibCheck: true`, `target: "ES2022"`, `module: "ESNext"`, `moduleResolution: "Bundler"`
    - Include `src/` and `tests/`
    - _Requirements: 5.2, 7.4_
  - [x] 1.3 Create `.gitignore`
    - Include `node_modules/` and `pipeline/.venv/`
    - No other entries — the Worker and Vite setup comes with the record-shop spec
    - _Requirements: 5.2_
  - [x] 1.4 Install dependencies
    - Run `npm install` to generate `package-lock.json`
    - Commit `package.json`, `package-lock.json`, `tsconfig.json`, and `.gitignore`
    - _Requirements: 5.2_

- [x] 2. Create shared types (`src/rights/types.ts`)
  - [x] 2.1 Write all TypeScript type definitions with no logic
    - Define `ConfidenceLevel`, `Confident<T>`, `CalendarDate`
    - Define `SongInput`, `RecordingInput`, `GateInput`
    - Define `DiscSideInput`, `DiscInput`
    - Define `RecordingRuleLabel`, `SongRuleLabel`, `LockReason`
    - Define `RecordingRuleResult`, `SongRuleResult`
    - Define `Provenance`, `GateResult`, `DiscGateResult`
    - _Requirements: 1.1, 7.1_

- [x] 3. Implement `src/rights/date.ts`
  - [x] 3.1 Implement `usWideDate` and `isOnOrAfter` in `date.ts`
    - Implement `usWideDate(utcTimestamp: number): CalendarDate`: subtract 12 hours (43 200 000 ms) from the timestamp and return the UTC calendar date of the result
    - Implement `isOnOrAfter(date: CalendarDate, other: CalendarDate): boolean`: compares year first, then month, then day; returns `true` when `date` is the same day as or later than `other`
    - Export both from `date.ts`; `isOnOrAfter` is NOT re-exported from `index.ts`
    - No side effects
    - _Requirements: 5.1, 5.2_

- [x] 4. Implement `src/rights/recording.ts`
  - [x] 4.1 Implement `evaluateRecording` and export `MMA_BASELINE_YEAR = 2022`
    - Import `isOnOrAfter` from `date.ts`
    - `pre-1923`: `freeOn = { year: Math.max(issueYear + 100, MMA_BASELINE_YEAR), month: 1, day: 1 }`; `ended = isOnOrAfter(evalDate, freeOn)`
    - `1923–1946`: `freeOn = { year: issueYear + 101, month: 1, day: 1 }`; `ended = isOnOrAfter(evalDate, freeOn)`
    - `after-1946`: `rule: "after-1946"`, `freeOn: null`, `ended: false`
    - Return `RecordingRuleResult`
    - _Requirements: 2.2, 2.3, 2.4_

- [x] 5. Implement `src/rights/song.ts`
  - [x] 5.1 Implement `evaluateSong(input: SongInput, date: CalendarDate): SongRuleResult`
    - Import `isOnOrAfter` from `date.ts`
    - Traditional path: if `isTraditional` is `high` confidence `true` AND `versionRegistration` is `high` confidence with inner `null` → `rule: "traditional"`, `freeOn: null`, `ended: true`
    - Traditional path with registration: if `isTraditional` is `high` confidence `true` AND `versionRegistration` is `high` confidence with inner non-null → `rule: "traditional"`, `freeOn = { year: versionRegistration.value.year + 96, month: 1, day: 1 }`, `ended = isOnOrAfter(evalDate, freeOn)`
    - Non-traditional path: `freeOn` is the LATER of `(rightsYear + 96)` and `(versionRegistration.value.year + 96)` when a high-confidence non-null registration exists; `ended = isOnOrAfter(evalDate, freeOn)`
    - Note: confidence-below-high and outer-null `versionRegistration` are handled upstream in `gate.ts` before this function is called; `evaluateSong` only runs after those gates have passed
    - _Requirements: 2.5, 2.7, 2.8_

- [x] 6. Implement `src/rights/gate.ts`
  - [x] 6.1 Implement the `evaluate(input: GateInput, date: CalendarDate): GateResult` pipeline
    - Wrap the entire body in `try/catch`; on unexpected error return `{ status: "locked", lockReason: "missing", recordingRule: null, songRule: null, reason: "internal error: " + sanitisedMessage }`
    - **Step A — Pre-compute `recordingRule`**: if `issueYear` is non-null, `high` confidence, AND `issueYear.value` is a whole number (`Number.isInteger(issueYear.value)` is `true`), call `evaluateRecording` immediately and store the result. This ensures every lock result that knows the issue year reports `recordingRule`, and P14 gets consistent `recordingRule` for both disc sides regardless of which other fields are missing. A malformed (non-integer) year at high confidence must NOT call `evaluateRecording`, because it would put a meaningless date in `recordingRule` on a result that is locked as missing.
    - **Step B — Pre-compute `songRule`**: if the song fields pass the missing/uncertain checks, call `evaluateSong` and store the result. Do this before deciding steps 5 and 6, so that both `recordingRule.freeOn` and `songRule.freeOn` are available when computing the result's `freeOn`.
    - Apply lock checks in strict priority order:
      1. **foreign**: `isUSIssue` non-null, `high` confidence, value `false` → `lockReason: "foreign"`, no `freeOn`
      2. **out-of-scope**: `issueYear` non-null, `high` confidence, value > 1946 → `lockReason: "out-of-scope"`, `recordingRule: { rule: "after-1946", freeOn: null }`, no `freeOn`
      3. **missing**: any required field is `null`, outer-null `versionRegistration`, blank or whitespace-only `catalogNumber`, blank or whitespace-only `sourceUrl.value`, a year value that is not a whole number (i.e. `!Number.isInteger(value)` for `issueYear.value`, `rightsYear.value`, or `versionRegistration.value.year`), or `isUSIssue.value` that is not strictly `true` or `false` → `lockReason: "missing"`, no `freeOn`. Also missing: any of those year values that is below `EARLIEST_PLAUSIBLE_YEAR` (a named constant, `1800`, exported from `gate.ts`), so a dropped digit such as 195 for 1950 cannot clear as pre-1923. Exception: a null `rightsYear` does NOT trigger missing when `isTraditional` is `high` confidence `true`, because P2 specifies that a traditional tune needs no rights year (the song gate handles this correctly without a rightsYear)
      4. **uncertain**: any required field has a `confidence` that is not exactly `'high'` (this includes `undefined`, `'High'`, `'medium'`, `'low'`, or any other value that is not strictly the string `'high'`; never test for `'medium'` or `'low'` by name — test for `!== 'high'`; this check applies including `versionRegistration`) → `lockReason: "uncertain"`, no `freeOn`
      5. **recording-term-running**: pre-computed `recordingRule.ended` is `false` → `lockReason: "recording-term-running"`; `freeOn` is the later of `recordingRule.freeOn` and `songRule.freeOn` (if both known)
      6. **song-term-running**: pre-computed `songRule.ended` is `false` → `lockReason: "song-term-running"`; `freeOn` is the later of `recordingRule.freeOn` and `songRule.freeOn`
      7. **cleared**: all checks pass AND `isUSIssue.value` is exactly `true` → `status: "cleared"`, populate `provenance`; `freeOn` is the later of `recordingRule.freeOn` and `songRule.freeOn`
    - Traditional tune with no registration contributes no `songRule.freeOn`; in that case `freeOn` equals `recordingRule.freeOn`
    - `reason` string must be non-empty and ≤ 500 characters
    - _Requirements: 2.1, 3.1, 4.1, 7.1_
  - [x] 6.2 Implement `evaluateDisc(input: DiscInput, date: CalendarDate): DiscGateResult`
    - Wrap the entire body in its own `try/catch`; on unexpected error set both `sideA` and `sideB` to the internal-error locked result `{ status: "locked", lockReason: "missing", recordingRule: null, songRule: null, reason: "internal error: " + sanitisedMessage }`
    - Construct a `GateInput` for each side from disc-level `issueYear`, `catalogNumber`, `isUSIssue` + side's `song`, `sourceUrl`
    - Call the internal gate pipeline for sideA and sideB independently
    - Return `{ sideA: GateResult, sideB: GateResult }`
    - _Requirements: 6.1, 6.2, 6.3, 6.4_

- [x] 7. Create public API (`src/rights/index.ts`)
  - [x] 7.1 Re-export the public surface and nothing else
    - Re-export `evaluate`, `evaluateDisc` from `gate.ts`
    - Re-export `usWideDate` from `date.ts`
    - Re-export all input and result types from `types.ts`
    - Do NOT re-export anything from `recording.ts` or `song.ts` directly
    - Do NOT re-export `isOnOrAfter` from `date.ts`
    - _Requirements: 1.1, 5.1, 7.1_

- [x] 8. Checkpoint — compile and verify module structure
  - Run `npm run typecheck` to confirm the module compiles cleanly with no type errors before writing any tests. Ask the user if anything is ambiguous.

- [x] 9. Create shared test generators (`tests/rights/generators.ts`)
  - [x] 9.1 Create `tests/rights/generators.ts` and implement `arbDate`
    - Produce `CalendarDate` values clustered ±3 days around every Dec 31 and Jan 1 from 1990–2070, plus uniform random dates in that range
    - _Requirements: 2.1, 2.2, 2.3, 6.1, 6.2, 5.1, 6.4, 7.1_
  - [x] 9.2 Add `arbRecord` to `tests/rights/generators.ts`
    - Produce `GateInput` values covering: all fields valid at `high` confidence; individual required fields set to `null`, blank, or `medium`/`low`; traditional tunes; version registrations both earlier and later than the song's rights year; outer-null `versionRegistration`; blank and whitespace-only `sourceUrl.value`
    - Include valid records whose song was published or registered 5 to 21 years after the issue year, so the song term outlasts the recording term: plain song, later version registration, and traditional tune with a version registration
    - Also add `arbRecordAndDate`: a fully valid record with a date within 3 days either side of that record's own recording free-on date or song free-on date, computed in the generator from the formulas in `rights-rules.md` (do NOT import `recording.ts` or `song.ts`). P1 and P4 use it alongside the existing generators
    - _Requirements: 2.1, 2.5, 2.7, 2.8, 3.1, 4.1, 4.2, 7.1_
  - [x] 9.3 Add `arbDisc` to `tests/rights/generators.ts`
    - Produce `DiscInput` values with a single randomly chosen disc-level `issueYear`, `catalogNumber`, `isUSIssue`, and independently generated `DiscSideInput` values for each side
    - _Requirements: 6.1, 6.2_
  - [x] 9.4 Add `arbUTCTimestamp` to `tests/rights/generators.ts`
    - Produce timestamps ±1 hour around every 12:00:00 UTC on Jan 1 from 1990–2070, plus uniform random timestamps in that range
    - _Requirements: 5.1_

- [x] 10. Write unit tests (`tests/rights/date.test.ts`, `recording.test.ts`, `song.test.ts`, `gate.test.ts`)
  - [x] 10.1 Unit tests for `date.ts` (`tests/rights/date.test.ts`)
    - `isOnOrAfter({year:2026,month:1,day:1}, {year:2026,month:1,day:1})` → `true` (same day)
    - `isOnOrAfter({year:2025,month:12,day:31}, {year:2026,month:1,day:1})` → `false` (day before)
    - `isOnOrAfter({year:2026,month:1,day:2}, {year:2026,month:1,day:1})` → `true` (day after)
    - `isOnOrAfter({year:2026,month:2,day:1}, {year:2026,month:1,day:1})` → `true` (later month)
    - `isOnOrAfter({year:2027,month:1,day:1}, {year:2026,month:1,day:1})` → `true` (later year)
    - _Requirements: 5.1, 5.2_
  - [x] 10.2 Unit tests for `recording.ts` (`tests/rights/recording.test.ts`)
    - Pre-1923 recordings use `MMA_BASELINE_YEAR` constant, not a hard-coded year
    - `freeOn` for a pre-1923 recording before 2022: `{ year: MMA_BASELINE_YEAR, month: 1, day: 1 }`
    - `freeOn` for 1923–1946: `{ year: issueYear + 101, month: 1, day: 1 }`
    - After-1946: `freeOn: null`, `ended: false`
    - _Requirements: 2.2, 2.3, 2.4_
  - [x] 10.3 Unit tests for `song.ts` (`tests/rights/song.test.ts`)
    - Song first published in 1931 with version registration from 1925: `freeOn = { year: 2027, month: 1, day: 1 }` (later of 1931+96=2027 and 1925+96=2021)
    - Traditional tune with no registration: `ended: true`, `freeOn: null`
    - Traditional tune with version registration: `freeOn = { year: regYear + 96, month: 1, day: 1 }`
    - _Requirements: 2.7, 2.8_
  - [x] 10.4 Unit tests for `gate.ts` (`tests/rights/gate.test.ts`)
    - `lockReason` priority: a record that is both foreign and missing reports `"foreign"`
    - `freeOn` on the `GateResult` is the later of the two term end dates
    - A 1930 recording (ends Jan 1 2031) with a song from 1940 (ends Jan 1 2036): locked as `"recording-term-running"`, `freeOn: { year: 2036, month: 1, day: 1 }`
    - A traditional tune locked by its recording term with no version registration: `freeOn` equals the recording's term end date
    - A record with missing non-traditional song rights year: `locked`, `lockReason: "missing"`, no `freeOn`
    - `reason` string is non-empty and ≤ 500 characters for every lock reason variant
    - `provenance` is populated on every cleared result
    - Disc: sideA and sideB may have different song verdicts even when recording verdicts are identical
    - `reason` for unexpected internal error starts with `"internal error:"`
    - A 1920 song with `versionRegistration` at `medium` confidence → `locked`, `lockReason: "uncertain"` (versionRegistration below high confidence locks all songs, including traditional)
    - A recording with `issueYear: { value: 1950, confidence: 'high' }` → `locked`, `lockReason: "out-of-scope"`, `recordingRule: { rule: "after-1946", freeOn: null }`, no `freeOn` on result
    - A disc with `issueYear: null` (no issue date) locks both sides as `"missing"` and the `reason` on each side mentions the issue date (Requirement 6.4)
    - A cleared traditional tune with no version registration has `freeOn` equal to `recordingRule.freeOn` (the recording's term end date), because no song `freeOn` exists
    - A blank and a whitespace-only `sourceUrl.value` at high confidence: `locked`, `lockReason: "missing"`
    - A disc that would clear, with side A's `sourceUrl` present and side B's null: side A clears, side B locks as `"missing"`; and the mirror case
    - `issueYear` 195, `rightsYear` 190, and a version registration year 192: each `locked`, `lockReason: "missing"` (below `EARLIEST_PLAUSIBLE_YEAR`)
    - A traditional tune at high confidence, with `rightsYear: null`, `versionRegistration: { value: null, confidence: 'high' }`, `isUSIssue: { value: true, confidence: 'high' }`, `issueYear: { value: 1925, confidence: 'high' }`, a valid non-blank `catalogNumber` and `sourceUrl`: should return `status: "cleared"` when evaluated on 2026-11-14 (the recording term ends Jan 1 2026, the traditional song with no registration is free)
    - _Requirements: 3.1, 4.1, 6.1, 6.4, 7.1_

- [x] 11. Write property tests
  - [x] 11.1 P1 — Cleared implies both terms ended (`P1-cleared-both-terms.property.test.ts`)
    - Tag: `// Feature: rights-gate | Property P1 (R1.2)`
    - For any `arbRecord` × `arbDate`: if `evaluate` returns `cleared`, assert recording term ended AND song term ended on that date
    - Compute expected term end dates directly from the formulas in `rights-rules.md` (issue year + 101 for 1923–1946, etc.) — do NOT import `recording.ts` or `song.ts`; a wrong formula in those modules must not silently pass the property
    - Assert: for every `arbRecord` output the `reason` does NOT start with `"internal error:"` (not limited to well-formed records)
    - Count cleared cases seen across all iterations; fail if no cleared case was encountered, to prevent a vacuously passing test
    - Also run it with `arbRecordAndDate`, with the same assertions
    - Minimum 100 iterations
    - _Requirements: 2.1_
  - [x] 11.2 P2 — Missing or uncertain implies locked (`P2-missing-uncertain-locked.property.test.ts`)
    - Tag: `// Feature: rights-gate | Property P2 (R1.3)`
    - For any `arbRecord` × `arbDate` where at least one required field is absent or below `high` confidence: assert `status: "locked"`
    - Assert: for every `arbRecord` output the `reason` does NOT start with `"internal error:"` (the P2 generator only produces records with missing or uncertain fields, so this guards against the fallback path being silently triggered on those inputs)
    - Minimum 100 iterations
    - _Requirements: 3.1_
  - [x] 11.3 P3 — Non-US issue implies locked (`P3-us-issue-locked.property.test.ts`)
    - Tag: `// Feature: rights-gate | Property P3 (R1.4)`
    - Generate records where every field except `isUSIssue` is valid at `high` confidence and `issueYear ≤ 1946`; vary `isUSIssue` across `null`, `medium`/`low` confidence, and `high` confidence `false`
    - Assert `locked` in all three cases; assert `lockReason: "foreign"` only when `isUSIssue` is high-confidence `false`
    - Minimum 100 iterations
    - _Requirements: 4.1, 4.2_
  - [x] 11.4 P4 — Monotonicity (`P4-monotonicity.property.test.ts`)
    - Tag: `// Feature: rights-gate | Property P4 (R1.2)`
    - For any `arbRecord` and two `arbDate` values d1 ≤ d2: if `evaluate` returns `cleared` on d1 then assert `cleared` on d2
    - Count cases where d1 produces `cleared` across all iterations; fail if none were encountered, to prevent a vacuously passing test
    - Also run it with `arbRecordAndDate`: cleared on the generated date implies cleared on the next day
    - Minimum 100 iterations
    - _Requirements: 2.1_
  - [x] 11.5 P5 — 1923–1946 boundary (`P5-1923-1946-boundary.property.test.ts`)
    - Tag: `// Feature: rights-gate | Property P5 (R1.2)`
    - For any `issueYear` in [1923, 1946] with a fully valid record whose song term has already ended: assert `locked` on Dec 31 of (issueYear + 100) and `cleared` on Jan 1 of (issueYear + 101)
    - Minimum 100 iterations
    - _Requirements: 2.3_
  - [x] 11.6 P14 — Disc sides share recording verdict (`P14-disc-sides.property.test.ts`)
    - Tag: `// Feature: rights-gate | Property P14 (R1.6)`
    - For any `arbDisc` × `arbDate`: assert `sideA.recordingRule` and `sideB.recordingRule` are identical (same `rule` and same `freeOn`)
    - Minimum 100 iterations
    - _Requirements: 6.1, 6.2_
  - [x] 11.7 P16 — usWideDate returns UTC−12 date (`P16-us-wide-date.property.test.ts`)
    - Tag: `// Feature: rights-gate | Property P16 (R1.5)`
    - For any `arbUTCTimestamp`: assert the result equals the UTC calendar date of (timestamp − 12 hours), computed independently using `new Date(timestamp - 43_200_000)` and reading `.getUTCFullYear()`, `.getUTCMonth() + 1`, `.getUTCDate()`
    - Also assert the Jan 1 boundary: timestamps before 12:00:00 UTC Jan 1 return Dec 31 of the prior year; timestamps at or after return Jan 1 of the new year
    - Minimum 100 iterations
    - _Requirements: 5.1_
  - [x] 11.8 P17 — Gate is total, never throws (`P17-total-never-throws.property.test.ts`)
    - Tag: `// Feature: rights-gate | Property P17 (R1.6, R1.7)`
    - For any arbitrary input (including `null`, wrong types, partial objects): assert both `evaluate` and `evaluateDisc` return a result object and never throw
    - Additionally, start from a fully valid record that clears, corrupt one field at a time with a wrong-typed value — `isUSIssue.value: "false"` (string), `issueYear.value: NaN`, `rightsYear.value: "1930"` (string), `versionRegistration.value.year: undefined`, `issueYear.value: 1925.5`, `rightsYear.value: 1899.5`, `versionRegistration.value.year: 1899.5`, `issueYear.value: 195`, `rightsYear.value: 190`, `versionRegistration.value.year: 192`, `issueYear.confidence: undefined` (not exactly `'high'`), `isUSIssue.confidence: "High"` (wrong case) — and assert each result is `locked`, never `cleared`
    - Minimum 100 iterations
    - _Requirements: 6.4, 7.1_

- [x] 11A. Review fixes
  - [x] 11A.1 P2 cases and `arbRecord` include a blank and a whitespace-only `sourceUrl.value`
  - [x] 11A.2 P24 — Song-term boundary (`P24-song-term-boundary.property.test.ts`)
    - Tag: `// Feature: rights-gate | Property P24 (R1.2)`
    - For any fully valid record whose recording term has ended before the song's free-on date: `locked` with `lockReason: "song-term-running"` on December 31 of the year before the song's free-on year, and `cleared` on January 1 of that year
    - Cover a plain song, a song with a later version registration, and a traditional tune with a version registration; count the cases of each kind and fail if any kind never ran
    - _Requirements: 2.5, 2.7, 2.8_
  - [x] 11A.3 Add `EARLIEST_PLAUSIBLE_YEAR = 1800` to `gate.ts`; years below it count as missing (requirement 3.9)

- [x] 12. Final checkpoint — run full test suite
  - Run `npm run typecheck && npm run test:rights` to confirm the test files type-check and all unit tests and property tests pass. Ask the user if anything fails or is unclear.
  - (Note: on PowerShell, use `;` instead of `&&`: `npm run typecheck ; npm run test:rights`)

## Notes

- All code is TypeScript strict mode; no `any` unless inside the P17 catch path
- The `src/rights/` module has zero I/O, zero DB calls, zero HTTP — it imports nothing outside itself
- `MMA_BASELINE_YEAR` is a named export from `recording.ts`; unit tests must reference it by name, not by value
- The try/catch in `gate.ts` is the only place a raw error value may appear; sanitise it (cap at 500 chars, strip stack trace) before putting it in `reason`
- Each property test is tagged with `// Feature: rights-gate | Property P<N> (R1.x)` at the top
- Shared generators in `tests/rights/generators.ts` are imported by every property test file — define them once; sub-tasks 9.1–9.4 each append to the same file
- `vitest --run` is the correct single-execution command; do not use watch mode
- Unit test files: `tests/rights/date.test.ts`, `tests/rights/recording.test.ts`, `tests/rights/song.test.ts`, `tests/rights/gate.test.ts`
- If a test fails, fix the source code — never change a file under `tests/rights/` to make a test pass without explicit approval from the user

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["1.4"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["3.1"] },
    { "id": 4, "tasks": ["4.1", "5.1"] },
    { "id": 5, "tasks": ["6.1"] },
    { "id": 6, "tasks": ["6.2"] },
    { "id": 7, "tasks": ["7.1"] },
    { "id": 8, "tasks": ["8"] },
    { "id": 9, "tasks": ["9.1"] },
    { "id": 10, "tasks": ["9.2"] },
    { "id": 11, "tasks": ["9.3"] },
    { "id": 12, "tasks": ["9.4"] },
    { "id": 13, "tasks": ["10.1", "10.2", "10.3", "10.4"] },
    { "id": 14, "tasks": ["11.1", "11.2", "11.3", "11.4", "11.5", "11.6", "11.7", "11.8"] },
    { "id": 15, "tasks": ["12"] }
  ]
}
```
