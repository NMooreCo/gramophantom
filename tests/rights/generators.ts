import * as fc from 'fast-check';
import type {
  CalendarDate,
  Confident,
  ConfidenceLevel,
  DiscInput,
  DiscSideInput,
  GateInput,
  SongInput,
} from '../../src/rights/types.js';

// ─── Task 9.1: arbDate ────────────────────────────────────────────────────────

/**
 * Produces CalendarDate values:
 *   - Clustered ±3 days around every Dec 31 and Jan 1 from 1990–2070
 *   - Plus uniform random dates in that year range
 */
export const arbDate: fc.Arbitrary<CalendarDate> = fc.oneof(
  // Boundary dates: Jan 1 and Dec 31 ± 3 days for each year 1990–2070
  fc.integer({ min: 1990, max: 2070 }).chain((year) => {
    const boundaries: CalendarDate[] = [];
    for (let offset = -3; offset <= 3; offset++) {
      // Around Jan 1
      const jan1 = new Date(Date.UTC(year, 0, 1 + offset));
      boundaries.push({
        year: jan1.getUTCFullYear(),
        month: jan1.getUTCMonth() + 1,
        day: jan1.getUTCDate(),
      });
      // Around Dec 31
      const dec31 = new Date(Date.UTC(year, 11, 31 + offset));
      boundaries.push({
        year: dec31.getUTCFullYear(),
        month: dec31.getUTCMonth() + 1,
        day: dec31.getUTCDate(),
      });
    }
    return fc.constantFrom(...boundaries);
  }),
  // Uniform random dates
  fc.record({
    year: fc.integer({ min: 1990, max: 2070 }),
    month: fc.integer({ min: 1, max: 12 }),
    day: fc.integer({ min: 1, max: 28 }), // safe across all months
  }),
);

// ─── Task 9.2: arbRecord ──────────────────────────────────────────────────────

function highConf<T>(value: T): Confident<T> {
  return { value, confidence: 'high' };
}

const arbLowOrMedConf: fc.Arbitrary<ConfidenceLevel> = fc.constantFrom(
  'medium',
  'low',
);

/** A fully valid SongInput for a non-traditional song. */
function arbValidNonTraditionalSong(): fc.Arbitrary<SongInput> {
  return fc.record({
    rightsYear: fc
      .integer({ min: 1850, max: 1946 })
      .map((y) => highConf(y)),
    isTraditional: fc.constant(highConf(false)),
    versionRegistration: fc.oneof(
      fc.constant(highConf(null)), // no registration
      fc
        .integer({ min: 1850, max: 1940 })
        .map((y) => highConf({ year: y } as { year: number } | null)),
    ),
  });
}

/** A fully valid SongInput for a traditional song with no registration. */
function arbValidTraditionalSongNoReg(): fc.Arbitrary<SongInput> {
  return fc.constant({
    rightsYear: null,
    isTraditional: highConf(true),
    versionRegistration: highConf(null),
  });
}

/** A fully valid SongInput for a traditional song with a version registration. */
function arbValidTraditionalSongWithReg(): fc.Arbitrary<SongInput> {
  return fc
    .integer({ min: 1850, max: 1940 })
    .map((y) => ({
      rightsYear: null,
      isTraditional: highConf(true),
      versionRegistration: highConf({ year: y } as { year: number } | null),
    }));
}

/** Produces fully valid GateInputs that can clear (issueYear 1900–1946). */
function arbValidRecord(): fc.Arbitrary<GateInput> {
  return fc.record({
    recording: fc.record({
      issueYear: fc.integer({ min: 1900, max: 1946 }).map((y) => highConf(y)),
      catalogNumber: fc.string({ minLength: 1, maxLength: 20 }).filter(
        (s) => s.trim().length > 0,
      ),
      sourceUrl: fc
        .webUrl()
        .map((u) => highConf(u)),
      isUSIssue: fc.constant(highConf(true)),
    }),
    song: fc.oneof(
      arbValidNonTraditionalSong(),
      arbValidTraditionalSongNoReg(),
      arbValidTraditionalSongWithReg(),
    ),
  });
}

/**
 * Produces GateInput values covering:
 * - Fully valid records
 * - Individual required fields set to null, blank, or medium/low confidence
 * - Traditional tunes
 * - Version registrations both earlier and later than the song's rights year
 * - Outer-null versionRegistration
 * - Blank and whitespace-only sourceUrl.value
 * - Records whose song term outlasts the recording term (song published/registered
 *   5–21 years after the issue year), covering the plain song path, a later version
 *   registration, and a traditional tune with a registration
 */
export const arbRecord: fc.Arbitrary<GateInput> = fc.oneof(
  // Fully valid
  arbValidRecord(),
  // issueYear null
  arbValidRecord().map((r) => ({
    ...r,
    recording: { ...r.recording, issueYear: null },
  })),
  // issueYear low/medium confidence
  arbValidRecord().chain((r) =>
    arbLowOrMedConf.map((c) => ({
      ...r,
      recording: {
        ...r.recording,
        issueYear: { value: r.recording.issueYear?.value ?? 1925, confidence: c },
      },
    })),
  ),
  // catalogNumber null
  arbValidRecord().map((r) => ({
    ...r,
    recording: { ...r.recording, catalogNumber: null },
  })),
  // catalogNumber blank
  arbValidRecord().map((r) => ({
    ...r,
    recording: { ...r.recording, catalogNumber: '   ' },
  })),
  // sourceUrl null
  arbValidRecord().map((r) => ({
    ...r,
    recording: { ...r.recording, sourceUrl: null },
  })),
  // sourceUrl blank (empty string)
  arbValidRecord().map((r) => ({
    ...r,
    recording: { ...r.recording, sourceUrl: { value: '', confidence: 'high' as const } },
  })),
  // sourceUrl whitespace-only
  arbValidRecord().map((r) => ({
    ...r,
    recording: { ...r.recording, sourceUrl: { value: '   ', confidence: 'high' as const } },
  })),
  // isUSIssue null
  arbValidRecord().map((r) => ({
    ...r,
    recording: { ...r.recording, isUSIssue: null },
  })),
  // isUSIssue false (foreign)
  arbValidRecord().map((r) => ({
    ...r,
    recording: { ...r.recording, isUSIssue: highConf(false) },
  })),
  // isUSIssue medium confidence
  arbValidRecord().chain((r) =>
    arbLowOrMedConf.map((c) => ({
      ...r,
      recording: { ...r.recording, isUSIssue: { value: true, confidence: c } },
    })),
  ),
  // versionRegistration outer-null
  arbValidRecord().map((r) => ({
    ...r,
    song: { ...r.song, versionRegistration: null },
  })),
  // versionRegistration medium confidence
  arbValidRecord().chain((r) =>
    arbLowOrMedConf.map((c) => ({
      ...r,
      song: {
        ...r.song,
        versionRegistration: { value: null, confidence: c },
      },
    })),
  ),
  // rightsYear null on non-traditional song
  arbValidRecord().map((r) => ({
    ...r,
    song: { ...r.song, isTraditional: highConf(false), rightsYear: null },
  })),
  // issueYear > 1946
  arbValidRecord().map((r) => ({
    ...r,
    recording: { ...r.recording, issueYear: highConf(1960) },
  })),
  // version registration later than rights year (non-traditional), standard range
  fc.record({
    recording: fc.record({
      issueYear: fc.integer({ min: 1900, max: 1946 }).map((y) => highConf(y)),
      catalogNumber: fc.string({ minLength: 1, maxLength: 20 }).filter(
        (s) => s.trim().length > 0,
      ),
      sourceUrl: fc.webUrl().map((u) => highConf(u)),
      isUSIssue: fc.constant(highConf(true)),
    }),
    song: fc
      .integer({ min: 1850, max: 1920 })
      .chain((ry) =>
        fc.integer({ min: ry + 5, max: ry + 20 }).map((regY) => ({
          rightsYear: highConf(ry),
          isTraditional: highConf(false),
          versionRegistration: highConf({ year: regY } as { year: number } | null),
        })),
      ),
  }),
  // Song outlasts recording — plain song path: rightsYear is 5–21 years after issueYear
  fc.integer({ min: 1923, max: 1946 }).chain((issueYear) =>
    fc.integer({ min: issueYear + 5, max: issueYear + 21 }).chain((songYear) =>
      fc.webUrl().map((url) => ({
        recording: {
          issueYear: highConf(issueYear),
          catalogNumber: `CAT-${issueYear}`,
          sourceUrl: highConf(url),
          isUSIssue: highConf(true),
        },
        song: {
          rightsYear: highConf(songYear),
          isTraditional: highConf(false),
          versionRegistration: highConf(null),
        },
      })),
    ),
  ),
  // Song outlasts recording — later version registration: registration 5–21 years after issueYear
  fc.integer({ min: 1923, max: 1946 }).chain((issueYear) =>
    fc.integer({ min: issueYear + 5, max: issueYear + 21 }).chain((regYear) =>
      fc.webUrl().map((url) => ({
        recording: {
          issueYear: highConf(issueYear),
          catalogNumber: `CAT-${issueYear}`,
          sourceUrl: highConf(url),
          isUSIssue: highConf(true),
        },
        song: {
          rightsYear: highConf(issueYear - 5), // earlier than registration
          isTraditional: highConf(false),
          versionRegistration: highConf({ year: regYear }),
        },
      })),
    ),
  ),
  // Song outlasts recording — traditional tune with registration 5–21 years after issueYear
  fc.integer({ min: 1923, max: 1946 }).chain((issueYear) =>
    fc.integer({ min: issueYear + 5, max: issueYear + 21 }).chain((regYear) =>
      fc.webUrl().map((url) => ({
        recording: {
          issueYear: highConf(issueYear),
          catalogNumber: `CAT-${issueYear}`,
          sourceUrl: highConf(url),
          isUSIssue: highConf(true),
        },
        song: {
          rightsYear: null,
          isTraditional: highConf(true),
          versionRegistration: highConf({ year: regYear }),
        },
      })),
    ),
  ),
);

// ─── arbRecordAndDate ─────────────────────────────────────────────────────────

/**
 * Produces a fully valid GateInput together with a CalendarDate within ±3 days
 * of that record's own recording free-on date or song free-on date.
 *
 * The free-on dates are computed here from the formulas in rights-rules.md —
 * NOT by importing recording.ts or song.ts — so a bug in those modules cannot
 * make the boundary tests vacuously pass.
 *
 * Records are constructed so the song term outlasts the recording term in roughly
 * half the cases, ensuring song-term boundary dates are exercised too.
 */
export const arbRecordAndDate: fc.Arbitrary<{ input: GateInput; date: CalendarDate }> = fc.oneof(
  // Boundary around recording free-on date (1923–1946 range)
  fc.integer({ min: 1923, max: 1946 }).chain((issueYear) =>
    fc.integer({ min: -3, max: 3 }).chain((dayOffset) =>
      fc.webUrl().map((url) => {
        const recFreeYear = issueYear + 101;
        const d = new Date(Date.UTC(recFreeYear, 0, 1 + dayOffset));
        const date: CalendarDate = {
          year: d.getUTCFullYear(),
          month: d.getUTCMonth() + 1,
          day: d.getUTCDate(),
        };
        // Song year well in the past so recording term is the binding constraint
        const input: GateInput = {
          recording: {
            issueYear: highConf(issueYear),
            catalogNumber: `REC-${issueYear}`,
            sourceUrl: highConf(url),
            isUSIssue: highConf(true),
          },
          song: {
            rightsYear: highConf(1850),
            isTraditional: highConf(false),
            versionRegistration: highConf(null),
          },
        };
        return { input, date };
      }),
    ),
  ),
  // Boundary around song free-on date — plain song path, song outlasts recording
  fc.integer({ min: 1923, max: 1930 }).chain((issueYear) =>
    fc.integer({ min: issueYear + 5, max: issueYear + 21 }).chain((songYear) =>
      fc.integer({ min: -3, max: 3 }).chain((dayOffset) =>
        fc.webUrl().map((url) => {
          const songFreeYear = songYear + 96;
          const d = new Date(Date.UTC(songFreeYear, 0, 1 + dayOffset));
          const date: CalendarDate = {
            year: d.getUTCFullYear(),
            month: d.getUTCMonth() + 1,
            day: d.getUTCDate(),
          };
          const input: GateInput = {
            recording: {
              issueYear: highConf(issueYear),
              catalogNumber: `SONG-${issueYear}`,
              sourceUrl: highConf(url),
              isUSIssue: highConf(true),
            },
            song: {
              rightsYear: highConf(songYear),
              isTraditional: highConf(false),
              versionRegistration: highConf(null),
            },
          };
          return { input, date };
        }),
      ),
    ),
  ),
  // Boundary around song free-on date — later version registration path
  fc.integer({ min: 1923, max: 1930 }).chain((issueYear) =>
    fc.integer({ min: issueYear + 5, max: issueYear + 21 }).chain((regYear) =>
      fc.integer({ min: -3, max: 3 }).chain((dayOffset) =>
        fc.webUrl().map((url) => {
          const songFreeYear = regYear + 96;
          const d = new Date(Date.UTC(songFreeYear, 0, 1 + dayOffset));
          const date: CalendarDate = {
            year: d.getUTCFullYear(),
            month: d.getUTCMonth() + 1,
            day: d.getUTCDate(),
          };
          const input: GateInput = {
            recording: {
              issueYear: highConf(issueYear),
              catalogNumber: `REG-${issueYear}`,
              sourceUrl: highConf(url),
              isUSIssue: highConf(true),
            },
            song: {
              rightsYear: highConf(issueYear - 5),
              isTraditional: highConf(false),
              versionRegistration: highConf({ year: regYear }),
            },
          };
          return { input, date };
        }),
      ),
    ),
  ),
  // Boundary around song free-on date — traditional tune with registration
  fc.integer({ min: 1923, max: 1930 }).chain((issueYear) =>
    fc.integer({ min: issueYear + 5, max: issueYear + 21 }).chain((regYear) =>
      fc.integer({ min: -3, max: 3 }).chain((dayOffset) =>
        fc.webUrl().map((url) => {
          const songFreeYear = regYear + 96;
          const d = new Date(Date.UTC(songFreeYear, 0, 1 + dayOffset));
          const date: CalendarDate = {
            year: d.getUTCFullYear(),
            month: d.getUTCMonth() + 1,
            day: d.getUTCDate(),
          };
          const input: GateInput = {
            recording: {
              issueYear: highConf(issueYear),
              catalogNumber: `TRAD-${issueYear}`,
              sourceUrl: highConf(url),
              isUSIssue: highConf(true),
            },
            song: {
              rightsYear: null,
              isTraditional: highConf(true),
              versionRegistration: highConf({ year: regYear }),
            },
          };
          return { input, date };
        }),
      ),
    ),
  ),
);

// ─── Task 9.3: arbDisc ────────────────────────────────────────────────────────

function arbDiscSide(): fc.Arbitrary<DiscSideInput> {
  return fc.record({
    song: fc.oneof(
      arbValidNonTraditionalSong(),
      arbValidTraditionalSongNoReg(),
      arbValidTraditionalSongWithReg(),
    ),
    sourceUrl: fc.oneof(
      fc.webUrl().map((u) => highConf(u)),
      fc.constant(null),
    ),
  });
}

export const arbDisc: fc.Arbitrary<DiscInput> = fc.record({
  issueYear: fc.oneof(
    fc.integer({ min: 1900, max: 1946 }).map((y) => highConf(y)),
    fc.constant(null),
  ),
  catalogNumber: fc.oneof(
    fc
      .string({ minLength: 1, maxLength: 20 })
      .filter((s) => s.trim().length > 0),
    fc.constant(null),
  ),
  isUSIssue: fc.oneof(
    fc.constant(highConf(true) as Confident<boolean> | null),
    fc.constant(highConf(false) as Confident<boolean> | null),
    fc.constant(null),
  ),
  sideA: arbDiscSide(),
  sideB: arbDiscSide(),
});

// ─── Task 9.4: arbUTCTimestamp ────────────────────────────────────────────────

/**
 * Produces UTC timestamps:
 *   - ±1 hour around 12:00:00 UTC on every Jan 1 from 1990–2070
 *   - Plus uniform random timestamps in that range
 */
export const arbUTCTimestamp: fc.Arbitrary<number> = fc.oneof(
  // Boundary: ±1 hour around 12:00 UTC Jan 1 for each year
  fc.integer({ min: 1990, max: 2070 }).chain((year) => {
    const noon = Date.UTC(year, 0, 1, 12, 0, 0, 0);
    return fc.integer({ min: -3_600_000, max: 3_600_000 }).map(
      (offset) => noon + offset,
    );
  }),
  // Uniform random in range 1990–2070
  fc.integer({
    min: Date.UTC(1990, 0, 1),
    max: Date.UTC(2070, 11, 31),
  }),
);
