import { evaluateRecording } from './recording.js';
import { evaluateSong } from './song.js';
import type {
  CalendarDate,
  DiscGateResult,
  DiscInput,
  GateInput,
  GateResult,
  LockReason,
  Provenance,
  RecordingRuleResult,
  SongRuleResult,
} from './types.js';

// ─── Constants ───────────────────────────────────────────────────────────────

/**
 * Years below this value are implausible for a commercial recording, rights year
 * or version registration. A dropped digit (e.g. 195 typed for 1950) is a whole
 * number and would otherwise clear as pre-1923. Treat these as missing data.
 */
export const EARLIEST_PLAUSIBLE_YEAR = 1800;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function sanitiseMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  // Strip stack traces: take only the first line
  const firstLine = raw.split('\n')[0] ?? '';
  const prefix = 'internal error: ';
  const maxBody = 500 - prefix.length;
  return prefix + firstLine.slice(0, maxBody);
}

/** Returns the later of two CalendarDates, or the non-null one, or undefined. */
function laterOf(
  a: CalendarDate | null | undefined,
  b: CalendarDate | null | undefined,
): CalendarDate | undefined {
  if (a == null && b == null) return undefined;
  if (a == null) return b ?? undefined;
  if (b == null) return a;
  if (a.year !== b.year) return a.year > b.year ? a : b;
  if (a.month !== b.month) return a.month > b.month ? a : b;
  return a.day >= b.day ? a : b;
}

function isBlankString(s: string | null | undefined): boolean {
  return s == null || s.trim() === '';
}

// ─── Internal pipeline ───────────────────────────────────────────────────────

function runPipeline(input: GateInput, date: CalendarDate): GateResult {
  const { recording, song } = input;

  // ── Step A: Pre-compute recordingRule when issueYear is known and integer ──
  let recordingRule: RecordingRuleResult | null = null;
  if (
    recording.issueYear !== null &&
    recording.issueYear.confidence === 'high' &&
    Number.isInteger(recording.issueYear.value)
  ) {
    recordingRule = evaluateRecording(recording.issueYear.value, date);
  }

  // ── Lock check 1: foreign ──────────────────────────────────────────────────
  if (
    recording.isUSIssue !== null &&
    recording.isUSIssue.confidence === 'high' &&
    recording.isUSIssue.value === false
  ) {
    return {
      status: 'locked',
      lockReason: 'foreign',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Recording was not issued in the US.',
    };
  }

  // ── Lock check 2: out-of-scope ─────────────────────────────────────────────
  if (
    recording.issueYear !== null &&
    recording.issueYear.confidence === 'high' &&
    Number.isInteger(recording.issueYear.value) &&
    recording.issueYear.value > 1946
  ) {
    return {
      status: 'locked',
      lockReason: 'out-of-scope',
      recordingRule: { rule: 'after-1946', freeOn: null },
      songRule: null,
      reason: `Issue year ${recording.issueYear.value} is after 1946; recording is not in scope.`,
    };
  }

  // ── Determine whether isTraditional is high-confidence true ───────────────
  const isTraditionalHighTrue =
    song.isTraditional !== null &&
    song.isTraditional.confidence === 'high' &&
    song.isTraditional.value === true;

  // ── Lock check 3: missing ──────────────────────────────────────────────────
  // Check each required field. A null rightsYear is NOT missing for traditional tunes.

  if (recording.issueYear === null) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: null,
      songRule: null,
      reason: 'Issue year is missing.',
    };
  }
  if (!Number.isInteger(recording.issueYear.value)) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: null,
      songRule: null,
      reason: 'Issue year is not a whole number.',
    };
  }
  if (recording.issueYear.value < EARLIEST_PLAUSIBLE_YEAR) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: null,
      songRule: null,
      reason: `Issue year ${recording.issueYear.value} is below the earliest plausible year (${EARLIEST_PLAUSIBLE_YEAR}).`,
    };
  }
  if (isBlankString(recording.catalogNumber)) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Catalog number is missing or blank.',
    };
  }
  if (recording.sourceUrl === null) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Source URL is missing.',
    };
  }
  if (isBlankString(recording.sourceUrl.value)) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Source URL is blank.',
    };
  }
  if (recording.isUSIssue === null) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'US-issue flag is missing.',
    };
  }
  if (recording.isUSIssue.value !== true && recording.isUSIssue.value !== false) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'US-issue flag is not a boolean.',
    };
  }
  if (song.isTraditional === null) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Traditional-tune flag is missing.',
    };
  }
  if (song.versionRegistration === null) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Version-registration check has not been performed.',
    };
  }
  // versionRegistration inner-year must be a whole number if present
  if (
    song.versionRegistration.value !== null &&
    !Number.isInteger(song.versionRegistration.value.year)
  ) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Version-registration year is not a whole number.',
    };
  }
  if (
    song.versionRegistration.value !== null &&
    song.versionRegistration.value.year < EARLIEST_PLAUSIBLE_YEAR
  ) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: `Version-registration year ${song.versionRegistration.value.year} is below the earliest plausible year (${EARLIEST_PLAUSIBLE_YEAR}).`,
    };
  }
  // rightsYear: missing unless this is a high-confidence traditional tune
  if (song.rightsYear === null && !isTraditionalHighTrue) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Song rights year is missing.',
    };
  }
  if (
    song.rightsYear !== null &&
    !Number.isInteger(song.rightsYear.value)
  ) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Song rights year is not a whole number.',
    };
  }
  if (
    song.rightsYear !== null &&
    song.rightsYear.value < EARLIEST_PLAUSIBLE_YEAR
  ) {
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: `Song rights year ${song.rightsYear.value} is below the earliest plausible year (${EARLIEST_PLAUSIBLE_YEAR}).`,
    };
  }

  // ── Lock check 4: uncertain ────────────────────────────────────────────────
  // Any confidence that is not exactly 'high' is uncertain.
  if (recording.issueYear.confidence !== 'high') {
    return {
      status: 'locked',
      lockReason: 'uncertain',
      recordingRule: null,
      songRule: null,
      reason: 'Issue year confidence is not high.',
    };
  }
  if (recording.sourceUrl.confidence !== 'high') {
    return {
      status: 'locked',
      lockReason: 'uncertain',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Source URL confidence is not high.',
    };
  }
  if (recording.isUSIssue.confidence !== 'high') {
    return {
      status: 'locked',
      lockReason: 'uncertain',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'US-issue flag confidence is not high.',
    };
  }
  if (song.isTraditional.confidence !== 'high') {
    return {
      status: 'locked',
      lockReason: 'uncertain',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Traditional-tune flag confidence is not high.',
    };
  }
  if (song.versionRegistration.confidence !== 'high') {
    return {
      status: 'locked',
      lockReason: 'uncertain',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Version-registration confidence is not high.',
    };
  }
  if (song.rightsYear !== null && song.rightsYear.confidence !== 'high') {
    return {
      status: 'locked',
      lockReason: 'uncertain',
      recordingRule: recordingRule
        ? { rule: recordingRule.rule, freeOn: recordingRule.freeOn }
        : null,
      songRule: null,
      reason: 'Song rights year confidence is not high.',
    };
  }

  // ── All validations passed — pre-compute songRule ─────────────────────────
  // Step B: compute songRule now that all fields are confirmed valid.
  const songRule: SongRuleResult = evaluateSong(song, date);

  // recordingRule must be non-null here (issueYear is high-confidence integer)
  // TypeScript doesn't know this, so we assert:
  if (recordingRule === null) {
    // Should be unreachable, but guard defensively
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: null,
      songRule: { rule: songRule.rule, freeOn: songRule.freeOn },
      reason: 'Internal: recording rule could not be computed.',
    };
  }

  const combinedFreeOn = laterOf(recordingRule.freeOn, songRule.freeOn);

  // ── Lock check 5: recording-term-running ──────────────────────────────────
  if (!recordingRule.ended) {
    return {
      status: 'locked',
      lockReason: 'recording-term-running',
      recordingRule: { rule: recordingRule.rule, freeOn: recordingRule.freeOn },
      songRule: { rule: songRule.rule, freeOn: songRule.freeOn },
      freeOn: combinedFreeOn,
      reason: `Recording term runs until ${freeOnString(recordingRule.freeOn)}.`,
    };
  }

  // ── Lock check 6: song-term-running ───────────────────────────────────────
  if (!songRule.ended) {
    return {
      status: 'locked',
      lockReason: 'song-term-running',
      recordingRule: { rule: recordingRule.rule, freeOn: recordingRule.freeOn },
      songRule: { rule: songRule.rule, freeOn: songRule.freeOn },
      freeOn: combinedFreeOn,
      reason: `Song term runs until ${freeOnString(songRule.freeOn)}.`,
    };
  }

  // ── Lock check 7: cleared ─────────────────────────────────────────────────
  // isUSIssue.value === true is guaranteed because foreign check passed and
  // value is strictly boolean (checked above).
  const provenance: Provenance = {
    sourceUrl: recording.sourceUrl.value,
    catalogNumber: recording.catalogNumber!,
    issueYear: recording.issueYear.value,
    songRightsYear: song.rightsYear?.value ?? null,
  };

  return {
    status: 'cleared',
    lockReason: undefined,
    recordingRule: { rule: recordingRule.rule, freeOn: recordingRule.freeOn },
    songRule: { rule: songRule.rule, freeOn: songRule.freeOn },
    freeOn: combinedFreeOn,
    reason: `Cleared: recording free on ${freeOnString(recordingRule.freeOn)}, song free on ${freeOnString(songRule.freeOn)}.`,
    provenance,
  };
}

function freeOnString(d: CalendarDate | null | undefined): string {
  if (d == null) return 'unknown date';
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

// ─── Public API ──────────────────────────────────────────────────────────────

export function evaluate(input: GateInput, date: CalendarDate): GateResult {
  try {
    return runPipeline(input, date);
  } catch (err) {
    const reason = sanitiseMessage(err);
    return {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: null,
      songRule: null,
      reason,
    };
  }
}

export function evaluateDisc(input: DiscInput, date: CalendarDate): DiscGateResult {
  try {
    const sideAInput: GateInput = {
      recording: {
        issueYear: input.issueYear,
        catalogNumber: input.catalogNumber,
        isUSIssue: input.isUSIssue,
        sourceUrl: input.sideA.sourceUrl,
      },
      song: input.sideA.song,
    };
    const sideBInput: GateInput = {
      recording: {
        issueYear: input.issueYear,
        catalogNumber: input.catalogNumber,
        isUSIssue: input.isUSIssue,
        sourceUrl: input.sideB.sourceUrl,
      },
      song: input.sideB.song,
    };
    return {
      sideA: evaluate(sideAInput, date),
      sideB: evaluate(sideBInput, date),
    };
  } catch (err) {
    const reason = sanitiseMessage(err);
    const errorResult: GateResult = {
      status: 'locked',
      lockReason: 'missing',
      recordingRule: null,
      songRule: null,
      reason,
    };
    return { sideA: errorResult, sideB: errorResult };
  }
}
