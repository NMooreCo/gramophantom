# Design Document

## Overview

The rights gate is a pure TypeScript module (`src/rights/`) that decides whether a given recording may be downloaded on a given date under US public-domain law. It has no I/O, no side effects, and never reads the clock — the evaluation date is always passed in by the caller.

Two callers share the module:

- **Catalog importer** — calls `evaluate` on ingestion to stamp each recording with its initial cleared/locked status and provenance.
- **Worker cron job** — runs daily; calls `usWideDate(Date.now())` to obtain the US-wide calendar date, then calls `evaluate` for every currently-locked recording to discover newly freed titles.

The module returns a structured `GateResult` (or `DiscGateResult` for two-sided discs) containing the verdict, the rule applied, when the record will unlock, and a human-readable reason. No cutoff year is ever hard-coded; every term boundary is computed from the formulas in the domain rules.

---

## Architecture

### Component Diagram

```mermaid
graph TD
    subgraph Callers
        IMP[Catalog Importer]
        CRON[Worker Cron Job]
    end

    subgraph "src/rights/ (public API)"
        IDX[index.ts]
    end

    subgraph "src/rights/ (internals)"
        GATE[gate.ts]
        DATE[date.ts]
        REC[recording.ts]
        SONG[song.ts]
        TYPES[types.ts]
    end

    IMP -->|evaluate(input, date)| IDX
    IMP -->|evaluateDisc(discInput, date)| IDX
    CRON -->|usWideDate(timestamp)| IDX
    CRON -->|evaluate(input, date)| IDX
    CRON -->|evaluateDisc(discInput, date)| IDX

    IDX --> GATE
    IDX --> DATE
    IDX -->|re-exports all types| TYPES
    GATE --> REC
    GATE --> SONG
    GATE --> TYPES
    REC --> TYPES
    SONG --> TYPES
    DATE --> TYPES
```

### Data-Flow Diagram

```mermaid
sequenceDiagram
    participant Caller
    participant index.ts
    participant date.ts
    participant gate.ts
    participant recording.ts
    participant song.ts

    Note over Caller,date.ts: Step 1 — resolve evaluation date (cron only)
    Caller->>index.ts: usWideDate(Date.now())
    index.ts->>date.ts: usWideDate(utcTimestamp)
    date.ts-->>Caller: { year, month, day }

    Note over Caller,song.ts: Step 2a — evaluate single track
    Caller->>index.ts: evaluate(gateInput, evalDate)
    index.ts->>gate.ts: evaluate(gateInput, evalDate)
    gate.ts->>gate.ts: foreign check
    gate.ts->>gate.ts: scope check
    gate.ts->>gate.ts: missing check
    gate.ts->>gate.ts: uncertain check
    gate.ts->>recording.ts: evaluateRecording(input, evalDate)
    recording.ts-->>gate.ts: RecordingRuleResult
    gate.ts->>song.ts: evaluateSong(input, evalDate)
    song.ts-->>gate.ts: SongRuleResult
    gate.ts->>gate.ts: assemble GateResult
    gate.ts-->>Caller: GateResult

    Note over Caller,song.ts: Step 2b — evaluate two-sided disc
    Caller->>index.ts: evaluateDisc(discInput, evalDate)
    index.ts->>gate.ts: evaluateDisc(discInput, evalDate)
    gate.ts->>gate.ts: construct GateInput for each side from disc-level fields
    gate.ts->>gate.ts: run internal pipeline for sideA
    gate.ts->>gate.ts: run internal pipeline for sideB
    gate.ts-->>Caller: DiscGateResult
```

---

## Components and Interfaces

### `src/rights/types.ts`

Holds every shared type. No logic.

### `src/rights/date.ts`

Exports `usWideDate`. Also exports the internal helper `isOnOrAfter` used by `recording.ts` and `song.ts`; `isOnOrAfter` is NOT re-exported from `index.ts`.

**Responsibility:** Two utilities, no side effects:
- `usWideDate(utcTimestamp: number): CalendarDate` — translates a UTC millisecond timestamp into the latest calendar date that has fully begun in every US time zone (UTC−12 to UTC−5), computed as the UTC calendar date of `utcTimestamp − 12 hours`.
- `isOnOrAfter(date: CalendarDate, other: CalendarDate): boolean` — returns `true` when `date` is the same day as or later than `other`. Used by `recording.ts` and `song.ts` to test whether a term has ended; avoids `>=` on two objects, which compares references rather than values and always evaluates to `true` in JavaScript.

### `src/rights/recording.ts`

Exports `evaluateRecording`.

**Responsibility:** Given a validated issue year and the evaluation date, classify the recording under one of the three term rules and return a `RecordingRuleResult` — including whether the term has ended and the `freeOn` date where computable.

Exports the named constant `MMA_BASELINE_YEAR = 2022`.

### `src/rights/song.ts`

Exports `evaluateSong`.

**Responsibility:** Given the song portion of a validated gate input and the evaluation date, classify the song under `song-term` or `traditional` and return a `SongRuleResult` — including whether the term has ended and the `freeOn` date where computable.

The song's `freeOn` is the **LATER** of:
- January 1 of (song `rightsYear` + 96), if the song has a known rights year and is not a traditional tune
- January 1 of (`versionRegistration.value.year` + 96), if `versionRegistration` is non-null (not outer-null), `versionRegistration.confidence` is `high`, and `versionRegistration.value` is non-null

Both terms must have ended for the song to be free. A version registration with confidence below `high` is not ignored — it causes `lockReason: "uncertain"` for all songs, traditional or not, because a registration that may still be running cannot be dismissed. A version registration is only disregarded when `versionRegistration` is `high` confidence with inner value `null` (i.e., the check was done and nothing was found).

For a traditional tune: `freeOn` comes solely from any version registration that exists; if there is none (`versionRegistration` is high confidence with inner null), the song has no term end and contributes no `freeOn`.

### `src/rights/gate.ts`

Exports two functions:
- `evaluate(input: GateInput, date: CalendarDate): GateResult` — single-track evaluation
- `evaluateDisc(input: DiscInput, date: CalendarDate): DiscGateResult` — two-sided disc evaluation. `evaluateDisc` constructs a `GateInput` for each side by combining the disc-level `issueYear`, `catalogNumber`, and `isUSIssue` with the side's `song` and `sourceUrl`, then calls the internal gate pipeline for each side. This ensures both sides always receive the same issue date by construction rather than by call-site convention.

**Responsibility:** Orchestrate the full evaluation pipeline in this exact priority order. Wraps the entire body in a try/catch so it can never throw. Assembles the final `GateResult` or `DiscGateResult`.

**Evaluation order (determines `lockReason` when multiple reasons apply):**
1. **Foreign:** `isUSIssue` is non-null, `high` confidence, value `false` → `lockReason: "foreign"`
2. **Out-of-scope:** `issueYear` is non-null, `high` confidence, value > 1946 → `lockReason: "out-of-scope"`, `recordingRule.freeOn: null`
3. **Missing:** any required field is `null` or blank (including outer-null `versionRegistration`, blank `catalogNumber`, blank or whitespace-only `sourceUrl.value`), or a year value is not a whole number or is below `EARLIEST_PLAUSIBLE_YEAR` (1800; exported from `gate.ts`) → `lockReason: "missing"`
4. **Uncertain:** any required field has a `confidence` that is not exactly `'high'` (including `versionRegistration`, for all songs, traditional or not) → `lockReason: "uncertain"`
5. **Recording term running:** recording term has not ended on the evaluation date → `lockReason: "recording-term-running"`
6. **Song term running:** song term (taking the later of any existing term dates) has not ended on the evaluation date → `lockReason: "song-term-running"`
7. **Cleared:** all checks pass → `status: "cleared"`, populate `provenance`

### `src/rights/index.ts`

**Responsibility:** The sole public API surface. Re-exports from `gate.ts`: `evaluate` and `evaluateDisc`. Re-exports from `date.ts`: `usWideDate`. Re-exports from `types.ts`: all input types (`GateInput`, `DiscInput`, `DiscSideInput`, `RecordingInput`, `SongInput`, `Confident`, `CalendarDate`, `ConfidenceLevel`) and all result types (`GateResult`, `DiscGateResult`, `Provenance`, `LockReason`, `RecordingRuleLabel`, `SongRuleLabel`). Nothing from the internal modules (`recording.ts`, `song.ts`) is exported beyond what is re-exported through `types.ts`. Callers (the importer and the Worker) import everything they need from `src/rights/index.ts` only.

### `tests/rights/generators.ts`

Shared fast-check arbitraries used by all property test files.

---

## Data Models

### Complete TypeScript Type Definitions

```typescript
// ─── Confidence ──────────────────────────────────────────────────────────────

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface Confident<T> {
  value: T;
  confidence: ConfidenceLevel;
}

// ─── Date ────────────────────────────────────────────────────────────────────

/** A calendar date with no time component. */
export interface CalendarDate {
  year: number;
  month: number;   // 1–12
  day: number;     // 1–31
}

// ─── Song ─────────────────────────────────────────────────────────────────────

/**
 * Rights-relevant fields for the underlying composition.
 *
 * rightsYear is the EARLIER of first-publication year and first-registration
 * year in the US, because the copyright term runs from whichever event came
 * first.
 *
 * versionRegistration: Confident<{ year: number } | null> | null
 *   - outer null: nobody has checked (treated as missing → locked)
 *   - inner null: checked and no registration found (high confidence = no registration exists)
 *   - inner { year }: a registration covering this specific version exists
 * A traditional tune clears only when BOTH isTraditional is high confidence
 * AND versionRegistration is high confidence with inner null.
 */
export interface SongInput {
  rightsYear: Confident<number> | null;
  isTraditional: Confident<boolean> | null;
  versionRegistration: Confident<{ year: number } | null> | null;
}

// ─── Recording ───────────────────────────────────────────────────────────────

export interface RecordingInput {
  issueYear: Confident<number> | null;
  catalogNumber: string | null;
  sourceUrl: Confident<string> | null;
  isUSIssue: Confident<boolean> | null;
}

// ─── Gate Input ──────────────────────────────────────────────────────────────

/** Input for evaluating a single track. */
export interface GateInput {
  recording: RecordingInput;
  song: SongInput;
}

/**
 * Input for evaluating a two-sided disc.
 * issueYear, catalogNumber, and isUSIssue are disc-level fields shared by
 * both sides. Each side contributes only its own song and sourceUrl.
 * evaluateDisc applies the disc-level fields to both sides by construction,
 * so callers cannot accidentally give the two sides different issue dates.
 */
export interface DiscSideInput {
  song: SongInput;
  sourceUrl: Confident<string> | null;
}

export interface DiscInput {
  issueYear: Confident<number> | null;
  catalogNumber: string | null;
  isUSIssue: Confident<boolean> | null;
  sideA: DiscSideInput;
  sideB: DiscSideInput;
}

// ─── Internal Rule Results ────────────────────────────────────────────────────

export type RecordingRuleLabel = 'pre-1923' | '1923-1946' | 'after-1946';
export type SongRuleLabel = 'song-term' | 'traditional';

export type LockReason =
  | 'foreign'
  | 'out-of-scope'
  | 'missing'
  | 'uncertain'
  | 'recording-term-running'
  | 'song-term-running';

export interface RecordingRuleResult {
  rule: RecordingRuleLabel;
  /** January 1 on which the recording term ends/ended; null when not computable. */
  freeOn: CalendarDate | null;
  /** Whether the recording term has ended on the evaluation date. */
  ended: boolean;
}

export interface SongRuleResult {
  rule: SongRuleLabel;
  /** January 1 on which the song term ends/ended; null when not computable. */
  freeOn: CalendarDate | null;
  /** Whether the song term has ended on the evaluation date. */
  ended: boolean;
}

// ─── Gate Result ─────────────────────────────────────────────────────────────

export interface Provenance {
  sourceUrl: string;
  catalogNumber: string;
  issueYear: number;
  songRightsYear: number | null;
}

export interface GateResult {
  status: 'cleared' | 'locked';

  /** Present whenever the recording rule could be determined. */
  recordingRule: {
    rule: RecordingRuleLabel;
    freeOn: CalendarDate | null;
  } | null;

  /** Present whenever the song rule could be determined. */
  songRule: {
    rule: SongRuleLabel;
    freeOn: CalendarDate | null;
  } | null;

  /**
   * Present only when status is 'locked'.
   * Reports the first applicable reason in priority order:
   * foreign → out-of-scope → missing → uncertain →
   * recording-term-running → song-term-running
   */
  lockReason?: LockReason;

  /**
   * The date the record becomes (or became) fully free.
   * Present only when the gate knows the complete answer:
   * - status "cleared": the later of recordingRule.freeOn and songRule.freeOn
   *   (a traditional tune with no version registration contributes no song freeOn,
   *   so freeOn equals recordingRule.freeOn in that case)
   * - lockReason "recording-term-running" or "song-term-running": the later of
   *   recordingRule.freeOn and songRule.freeOn (either term may be the binding one;
   *   a traditional tune with no version registration contributes no song freeOn,
   *   so freeOn equals recordingRule.freeOn in that case)
   * Absent for lockReason "foreign", "out-of-scope", "missing", and "uncertain",
   * because the gate does not know enough to compute a reliable unlock date.
   */
  freeOn?: CalendarDate;

  /** Non-empty plain-text explanation, ≤ 500 characters. */
  reason: string;

  /** Present only when status is 'cleared'. */
  provenance?: Provenance;
}

export interface DiscGateResult {
  sideA: GateResult;
  sideB: GateResult;
}
```

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Cleared implies both terms ended (R1.2)

*For any* recording input and evaluation date, if `evaluate` returns `status: "cleared"`, then:
- the recording term computed from the issue year has ended on that date, AND
- the song term has ended on that date — where the song term is the later of (rightsYear + 96, if non-traditional) and (versionRegistration.value.year + 96, if a high-confidence version registration exists)

**Validates: Requirements 2.1**

### Property 2: Any missing or uncertain field implies locked (R1.3)

*For any* recording input where at least one required rights field — issue year, catalog number, source URL, US-issue flag, `versionRegistration` (for all songs), or song rights year (for non-traditional songs) — is absent or carries a confidence level of `medium` or `low`, `evaluate` returns `status: "locked"`.

**Validates: Requirements 3.1**

### Property 3: Non-US issue implies locked (R1.4)

*For any* recording input in which every field except `isUSIssue` is valid at `high` confidence and the issue year is in scope (≤ 1946):
- If `isUSIssue` is `null` → `evaluate` returns `status: "locked"` with `lockReason: "missing"`
- If `isUSIssue.confidence` is `medium` or `low` → `evaluate` returns `status: "locked"` with `lockReason: "uncertain"`
- If `isUSIssue.value` is `false` at `high` confidence → `evaluate` returns `status: "locked"` with `lockReason: "foreign"`

All three cases are locked; only a confirmed non-US issue is `"foreign"`. Generating records where every other field is valid at `high` confidence and in scope ensures higher-priority lock reasons (out-of-scope, missing, uncertain from other fields) cannot mask the isUSIssue verdict.

**Validates: Requirements 4.1, 4.2**

### Property 4: Monotonicity — cleared on earlier date stays cleared on later date (R1.2)

*For any* recording input and two calendar dates d1 ≤ d2, if `evaluate` returns `status: "cleared"` on d1 then it also returns `status: "cleared"` on d2.

**Validates: Requirements 2.1**

### Property 5: 1923–1946 recording-term boundary at issue year + 101 (R1.2)

*For any* issue year in [1923, 1946], given a recording input with all fields at `high` confidence and a song whose term has already ended, `evaluate` returns `status: "locked"` on December 31 of (issue year + 100) and `status: "cleared"` on January 1 of (issue year + 101).

**Validates: Requirements 2.3**

### Property 24: Song-term boundary at the song's free-on year (R1.2)

*For any* fully valid record whose recording term has ended before the song's free-on date, `evaluate` returns `status: "locked"` with `lockReason: "song-term-running"` on December 31 of (song free-on year − 1), and `status: "cleared"` on January 1 of the song free-on year. The property is run for three song kinds (a plain song, a song with a later version registration, a traditional tune with a version registration), and fails if any kind never ran. It is the song-term mirror of P5.

**Validates: Requirements 2.5, 2.7, 2.8**

### Property 14: Both disc sides share issue date and recording verdict (R1.6)

*For any* disc input, `evaluateDisc` returns a `DiscGateResult` in which `sideA.recordingRule` and `sideB.recordingRule` are identical (same rule label and same `freeOn` date), because `DiscInput` carries a single `issueYear` applied to both sides by construction.

**Validates: Requirements 6.1, 6.2**

### Property 16: usWideDate returns UTC−12 calendar date (R1.5)

*For any* UTC timestamp, `usWideDate(ts)` returns the UTC calendar date of `(ts − 12 hours)`: for timestamps before 12:00:00 UTC on January 1 it returns December 31 of the prior year, and for timestamps at or after 12:00:00 UTC on January 1 it returns January 1 of the new year.

**Validates: Requirements 5.1**

### Property 17: Gate is total — never throws (R1.6, R1.7)

*For any* input value, including partial, malformed, or structurally invalid records, `evaluate` returns a `GateResult` object and never throws or rejects.

**Validates: Requirements 6.4, 7.1**

---

## Error Handling

Because the gate is a pure function consumed by two callers, errors are handled by returning a locked result rather than throwing.

| Situation | Handling |
|---|---|
| Required field is `null` or absent | Return `locked`, `lockReason: "missing"` |
| Required field has a `confidence` that is not exactly `'high'` (including `undefined`, `'High'`, any other string) | Return `locked`, `lockReason: "uncertain"` |
| `catalogNumber` is blank or whitespace-only | Return `locked`, `lockReason: "missing"` |
| `sourceUrl` is absent, blank, or whitespace-only | Return `locked`, `lockReason: "missing"` |
| Any year value (issue year, rights year, registration year) is a whole number below `EARLIEST_PLAUSIBLE_YEAR` (1800, a named constant in `gate.ts`) | Return `locked`, `lockReason: "missing"` (a dropped digit such as 195 for 1950 is data-entry error, not a pre-1923 recording) |
| `isUSIssue.value` is `false` at `high` confidence | Return `locked`, `lockReason: "foreign"` |
| `isUSIssue` is `null` (absent) | Return `locked`, `lockReason: "missing"` |
| `versionRegistration` is outer-null | Return `locked`, `lockReason: "missing"` |
| `issueYear.value > 1946` | Return `locked`, `lockReason: "out-of-scope"`, `freeOn: null` |
| Recording term has not ended | Return `locked`, `lockReason: "recording-term-running"` |
| Song term has not ended | Return `locked`, `lockReason: "song-term-running"` |
| Unexpected thrown error anywhere in the gate | Catch in `gate.ts`, return `locked`, `lockReason: "missing"`, `reason` starts with `"internal error:"` followed by the sanitised error message capped at 500 chars total |

**Priority order** when multiple reasons apply: `foreign` → `out-of-scope` → `missing` → `uncertain` → `recording-term-running` → `song-term-running`.

The `reason` string is always non-empty and never exceeds 500 characters. It is assembled by `gate.ts` from the outputs of `recording.ts` and `song.ts` combined with the lock reason, so callers never need to construct their own messages.

---

## Testing Strategy

### Tooling

| Tool | Role |
|---|---|
| **vitest** | Test runner (single-execution mode: `vitest --run`) |
| **fast-check** | Property-based testing library |
| TypeScript strict mode | Compile-time safety |

No external runtime dependencies are introduced; the module remains a pure TypeScript library.

### File Layout

```
tests/rights/
├── generators.ts                            ← shared fast-check arbitraries
├── date.test.ts                             ← unit tests for date.ts
├── recording.test.ts                        ← unit tests for recording.ts
├── song.test.ts                             ← unit tests for song.ts
├── gate.test.ts                             ← unit tests for gate.ts
├── P1-cleared-both-terms.property.test.ts
├── P2-missing-uncertain-locked.property.test.ts
├── P3-us-issue-locked.property.test.ts
├── P4-monotonicity.property.test.ts
├── P5-1923-1946-boundary.property.test.ts
├── P14-disc-sides.property.test.ts
├── P16-us-wide-date.property.test.ts
├── P17-total-never-throws.property.test.ts
└── P24-song-term-boundary.property.test.ts
```

### Shared Generators (`tests/rights/generators.ts`)

All arbitraries are defined once and imported by every property test file.

| Arbitrary | Description |
|---|---|
| `arbDate` | Dates clustered ±3 days around every Dec 31 and Jan 1 from 1990–2070, plus uniform random dates in that range |
| `arbRecord` | Recordings with random combinations of fields blanked (`null`) or marked `medium`/`low` confidence, as well as fully valid recordings. Includes traditional tunes, version registrations both earlier and later than the song's rights year, blank and whitespace-only `sourceUrl.value`, and valid records whose song was published or registered 5 to 21 years after the issue year (plain song, later version registration, traditional tune with a registration), so the song term outlasts the recording term. |
| `arbRecordAndDate` | A fully valid record plus a date within 3 days either side of that record's own recording free-on date or song free-on date. The free-on dates are computed in the generator from the formulas in `rights-rules.md`, not by importing `recording.ts` or `song.ts`. Used by P1 and P4 |
| `arbDisc` | Builds a `DiscInput` directly, with a single randomly chosen `issueYear` at the disc level and independently generated `DiscSideInput` values for each side |
| `arbUTCTimestamp` | Timestamps ±1 hour around every 12:00:00 UTC on January 1 from 1990–2070, plus uniform random timestamps in that range |

### Property Tests

Each property test runs a minimum of **100 iterations** via fast-check. Each test is tagged with a comment in the format:

```
// Feature: rights-gate | Property P<N> (R1.x)
```

| File | Property | Requirements |
|---|---|---|
| `P1-cleared-both-terms.property.test.ts` | Cleared implies both terms ended | R1.2 |
| `P2-missing-uncertain-locked.property.test.ts` | Any missing or uncertain field implies locked | R1.3 |
| `P3-us-issue-locked.property.test.ts` | Non-US issue implies locked | R1.4 |
| `P4-monotonicity.property.test.ts` | Monotonicity: cleared on d1 → cleared on d2 ≥ d1 | R1.2 |
| `P5-1923-1946-boundary.property.test.ts` | 1923–1946 boundary at issue year + 101 | R1.2, R1.5 |
| `P14-disc-sides.property.test.ts` | Both disc sides share issue date and recording verdict | R1.6 |
| `P16-us-wide-date.property.test.ts` | usWideDate returns UTC−12 calendar date | R1.5 |
| `P17-total-never-throws.property.test.ts` | Gate is total: never throws | R1.6, R1.7 |
| `P24-song-term-boundary.property.test.ts` | Song-term boundary at the song free-on year | R1.2 |

### Unit Tests

Unit tests live in `tests/rights/recording.test.ts`, `tests/rights/song.test.ts`, and `tests/rights/gate.test.ts`.

Unit tests (example-based) cover:

- The `reason` string is non-empty and ≤ 500 characters for every lock reason variant
- The `provenance` object is populated on every cleared result
- `lockReason` priority order: a recording that is both foreign and missing should report `"foreign"`, not `"missing"`
- The `freeOn` field on the result is the later of the two term end dates
- `MMA_BASELINE_YEAR` is used for pre-1923 recordings rather than a hard-coded value
- Disc evaluation: side A and B may have different song verdicts even when recording verdicts are identical
- A song first published in 1931 with a version registration from 1925: song rights year + 96 = January 1, 2027; version registration year + 96 = January 1, 2021. The later is January 1, 2027, so the recording is locked until January 1, 2027.
- A disc with side A's `sourceUrl` present and side B's null clears side A and locks side B as `"missing"`, and the mirror case, so each side is shown to use its own `sourceUrl`
- `issueYear` 195, `rightsYear` 190 and a registration year 192 are each locked as `"missing"` (below `EARLIEST_PLAUSIBLE_YEAR`)
- A record with a missing song rights year (non-traditional) returns `locked` with no `freeOn`, even though the recording term is computable — because `lockReason` is `"missing"` and the gate does not know the full unlock date
- A 1930 recording (recording term ends January 1, 2031) of a song first published in 1940 (song term ends January 1, 2036) is locked as `"recording-term-running"` and returns `freeOn: { year: 2036, month: 1, day: 1 }` — the song term is the later one even though the recording triggered the lock reason
- A traditional tune locked by its recording term (`lockReason: "recording-term-running"`) with no version registration returns `freeOn` equal to the recording's term end date, because no song `freeOn` exists to compete with it

**Fallback guard:** P1 and P2 additionally assert that for every `arbRecord` output the gate result's `reason` does NOT start with `"internal error:"`. This ensures the try/catch fallback cannot silently hide a logic bug and cannot make P17 pass trivially.

Unit tests are kept minimal; the property tests carry the bulk of input-coverage responsibility.
