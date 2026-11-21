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
  month: number; // 1–12
  day: number;   // 1–31
}

// ─── Song ────────────────────────────────────────────────────────────────────

/**
 * Rights-relevant fields for the underlying composition.
 *
 * rightsYear is the EARLIER of first-publication year and first-registration
 * year in the US, because the copyright term runs from whichever event came first.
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
   * - lockReason "recording-term-running" or "song-term-running": the later of
   *   recordingRule.freeOn and songRule.freeOn
   * Absent for lockReason "foreign", "out-of-scope", "missing", and "uncertain".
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
