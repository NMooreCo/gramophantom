import { describe, expect, it } from 'vitest';
import { evaluate, evaluateDisc } from '../../src/rights/gate.js';
import type { DiscInput, GateInput } from '../../src/rights/types.js';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function highConf<T>(value: T) {
  return { value, confidence: 'high' as const };
}

/** A fully cleared record: 1925 recording, 1900 song (free well before evalDate). */
function clearedRecord(): GateInput {
  return {
    recording: {
      issueYear: highConf(1925),
      catalogNumber: 'OKeh-40321',
      sourceUrl: highConf('https://example.com/source'),
      isUSIssue: highConf(true),
    },
    song: {
      rightsYear: highConf(1900),
      isTraditional: highConf(false),
      versionRegistration: highConf(null),
    },
  };
}

const evalDate = { year: 2026, month: 11, day: 14 };

// ─── lockReason priority ─────────────────────────────────────────────────────

describe('lockReason priority', () => {
  it('a record that is both foreign and has missing fields reports "foreign"', () => {
    const input: GateInput = {
      recording: {
        issueYear: highConf(1925),
        catalogNumber: null, // also missing
        sourceUrl: null,     // also missing
        isUSIssue: highConf(false), // foreign
      },
      song: {
        rightsYear: null,
        isTraditional: null,
        versionRegistration: null,
      },
    };
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('foreign');
  });

  it('a 1950 recording with missing song data reports "out-of-scope" not "missing"', () => {
    const input: GateInput = {
      recording: {
        issueYear: highConf(1950),
        catalogNumber: null, // also missing
        sourceUrl: null,
        isUSIssue: highConf(true),
      },
      song: {
        rightsYear: null,
        isTraditional: null,
        versionRegistration: null,
      },
    };
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('out-of-scope');
  });
});

// ─── out-of-scope ─────────────────────────────────────────────────────────────

describe('out-of-scope', () => {
  it('issueYear 1950 → locked, out-of-scope, recordingRule after-1946, no freeOn', () => {
    const input: GateInput = {
      ...clearedRecord(),
      recording: { ...clearedRecord().recording, issueYear: highConf(1950) },
    };
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('out-of-scope');
    expect(result.recordingRule).toEqual({ rule: 'after-1946', freeOn: null });
    expect(result.freeOn).toBeUndefined();
  });
});

// ─── missing ─────────────────────────────────────────────────────────────────

describe('missing', () => {
  it('a record with missing non-traditional song rights year → locked, missing, no freeOn', () => {
    const input: GateInput = {
      ...clearedRecord(),
      song: {
        rightsYear: null,
        isTraditional: highConf(false),
        versionRegistration: highConf(null),
      },
    };
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('missing');
    expect(result.freeOn).toBeUndefined();
  });

  it('sourceUrl with blank value → locked, missing', () => {
    const input: GateInput = {
      ...clearedRecord(),
      recording: { ...clearedRecord().recording, sourceUrl: { value: '', confidence: 'high' } },
    };
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('missing');
  });

  it('sourceUrl with whitespace-only value → locked, missing', () => {
    const input: GateInput = {
      ...clearedRecord(),
      recording: { ...clearedRecord().recording, sourceUrl: { value: '   ', confidence: 'high' } },
    };
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('missing');
  });

  it('issueYear 195 (below EARLIEST_PLAUSIBLE_YEAR) → locked, missing', () => {
    const input = {
      ...clearedRecord(),
      recording: { ...clearedRecord().recording, issueYear: { value: 195, confidence: 'high' as const } },
    } as unknown as GateInput;
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('missing');
  });

  it('rightsYear 190 (below EARLIEST_PLAUSIBLE_YEAR) → locked, missing', () => {
    const input = {
      ...clearedRecord(),
      song: { ...clearedRecord().song, rightsYear: { value: 190, confidence: 'high' as const } },
    } as unknown as GateInput;
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('missing');
  });

  it('versionRegistration year 192 (below EARLIEST_PLAUSIBLE_YEAR) → locked, missing', () => {
    const input = {
      ...clearedRecord(),
      song: {
        ...clearedRecord().song,
        versionRegistration: { value: { year: 192 }, confidence: 'high' as const },
      },
    } as unknown as GateInput;
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('missing');
  });
});

// ─── freeOn is the later of the two term end dates ───────────────────────────

describe('freeOn', () => {
  it('a 1930 recording (ends 2031) with song from 1940 (ends 2036): locked recording-term-running, freeOn 2036', () => {
    // 1930 recording ends Jan 1 2031; song from 1940 ends Jan 1 2036
    // On Nov 14 2026 neither has ended
    const input: GateInput = {
      recording: {
        issueYear: highConf(1930),
        catalogNumber: 'OKeh-30001',
        sourceUrl: highConf('https://example.com'),
        isUSIssue: highConf(true),
      },
      song: {
        rightsYear: highConf(1940),
        isTraditional: highConf(false),
        versionRegistration: highConf(null),
      },
    };
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('recording-term-running');
    expect(result.freeOn).toEqual({ year: 2036, month: 1, day: 1 });
  });

  it('a traditional tune locked by recording term with no registration: freeOn equals recording freeOn', () => {
    const input: GateInput = {
      recording: {
        issueYear: highConf(1930), // ends Jan 1 2031
        catalogNumber: 'OKeh-30002',
        sourceUrl: highConf('https://example.com'),
        isUSIssue: highConf(true),
      },
      song: {
        rightsYear: null,
        isTraditional: highConf(true),
        versionRegistration: highConf(null),
      },
    };
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('recording-term-running');
    expect(result.freeOn).toEqual({ year: 2031, month: 1, day: 1 });
  });

  it('a cleared traditional tune with no version registration: freeOn equals recordingRule.freeOn', () => {
    // 1925 recording ends Jan 1 2026, which is before evalDate
    const input: GateInput = {
      recording: {
        issueYear: highConf(1925),
        catalogNumber: 'OKeh-40321',
        sourceUrl: highConf('https://example.com'),
        isUSIssue: highConf(true),
      },
      song: {
        rightsYear: null,
        isTraditional: highConf(true),
        versionRegistration: highConf(null),
      },
    };
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('cleared');
    expect(result.freeOn).toEqual({ year: 2026, month: 1, day: 1 });
    expect(result.recordingRule?.freeOn).toEqual({ year: 2026, month: 1, day: 1 });
  });
});

// ─── reason string ───────────────────────────────────────────────────────────

describe('reason string', () => {
  const lockReasonInputs: Array<[string, GateInput]> = [
    [
      'foreign',
      {
        ...clearedRecord(),
        recording: { ...clearedRecord().recording, isUSIssue: highConf(false) },
      },
    ],
    [
      'out-of-scope',
      {
        ...clearedRecord(),
        recording: { ...clearedRecord().recording, issueYear: highConf(1950) },
      },
    ],
    [
      'missing',
      {
        ...clearedRecord(),
        recording: { ...clearedRecord().recording, issueYear: null },
      },
    ],
    [
      'uncertain',
      {
        ...clearedRecord(),
        recording: {
          ...clearedRecord().recording,
          issueYear: { value: 1925, confidence: 'medium' as const },
        },
      },
    ],
    [
      'recording-term-running',
      {
        recording: {
          issueYear: highConf(1940), // ends 2041
          catalogNumber: 'OKeh-50001',
          sourceUrl: highConf('https://example.com'),
          isUSIssue: highConf(true),
        },
        song: {
          rightsYear: highConf(1900),
          isTraditional: highConf(false),
          versionRegistration: highConf(null),
        },
      },
    ],
    [
      'song-term-running',
      {
        recording: {
          issueYear: highConf(1925), // ends 2026 (past)
          catalogNumber: 'OKeh-40001',
          sourceUrl: highConf('https://example.com'),
          isUSIssue: highConf(true),
        },
        song: {
          rightsYear: highConf(1935), // ends 2031 (future)
          isTraditional: highConf(false),
          versionRegistration: highConf(null),
        },
      },
    ],
  ];

  for (const [name, input] of lockReasonInputs) {
    it(`reason is non-empty and ≤500 chars for lockReason "${name}"`, () => {
      const result = evaluate(input, evalDate);
      expect(result.reason.length).toBeGreaterThan(0);
      expect(result.reason.length).toBeLessThanOrEqual(500);
    });
  }

  it('reason is non-empty and ≤500 chars for cleared result', () => {
    const result = evaluate(clearedRecord(), evalDate);
    expect(result.reason.length).toBeGreaterThan(0);
    expect(result.reason.length).toBeLessThanOrEqual(500);
  });
});

// ─── provenance ───────────────────────────────────────────────────────────────

describe('provenance', () => {
  it('is populated on every cleared result', () => {
    const result = evaluate(clearedRecord(), evalDate);
    expect(result.status).toBe('cleared');
    expect(result.provenance).toBeDefined();
    expect(result.provenance?.sourceUrl).toBe('https://example.com/source');
    expect(result.provenance?.catalogNumber).toBe('OKeh-40321');
    expect(result.provenance?.issueYear).toBe(1925);
    expect(result.provenance?.songRightsYear).toBe(1900);
  });

  it('provenance songRightsYear is null for a cleared traditional tune', () => {
    const input: GateInput = {
      recording: {
        issueYear: highConf(1925),
        catalogNumber: 'OKeh-40321',
        sourceUrl: highConf('https://example.com'),
        isUSIssue: highConf(true),
      },
      song: {
        rightsYear: null,
        isTraditional: highConf(true),
        versionRegistration: highConf(null),
      },
    };
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('cleared');
    expect(result.provenance?.songRightsYear).toBeNull();
  });
});

// ─── disc evaluation ─────────────────────────────────────────────────────────

describe('evaluateDisc', () => {
  it('sideA and sideB may have different song verdicts even when recording verdicts are identical', () => {
    const disc: DiscInput = {
      issueYear: highConf(1925),
      catalogNumber: 'OKeh-40321',
      isUSIssue: highConf(true),
      sideA: {
        sourceUrl: highConf('https://example.com/a'),
        song: {
          rightsYear: highConf(1900), // ends 1996 — cleared
          isTraditional: highConf(false),
          versionRegistration: highConf(null),
        },
      },
      sideB: {
        sourceUrl: highConf('https://example.com/b'),
        song: {
          rightsYear: highConf(1935), // ends 2031 — still running
          isTraditional: highConf(false),
          versionRegistration: highConf(null),
        },
      },
    };
    const result = evaluateDisc(disc, evalDate);
    expect(result.sideA.status).toBe('cleared');
    expect(result.sideB.status).toBe('locked');
    expect(result.sideB.lockReason).toBe('song-term-running');
    // Both sides have the same recording rule
    expect(result.sideA.recordingRule).toEqual(result.sideB.recordingRule);
  });

  it('a disc with issueYear: null locks both sides as "missing" with reason mentioning issue date', () => {
    const disc: DiscInput = {
      issueYear: null,
      catalogNumber: 'OKeh-40321',
      isUSIssue: highConf(true),
      sideA: {
        sourceUrl: highConf('https://example.com/a'),
        song: {
          rightsYear: highConf(1900),
          isTraditional: highConf(false),
          versionRegistration: highConf(null),
        },
      },
      sideB: {
        sourceUrl: highConf('https://example.com/b'),
        song: {
          rightsYear: highConf(1900),
          isTraditional: highConf(false),
          versionRegistration: highConf(null),
        },
      },
    };
    const result = evaluateDisc(disc, evalDate);
    expect(result.sideA.status).toBe('locked');
    expect(result.sideA.lockReason).toBe('missing');
    expect(result.sideB.status).toBe('locked');
    expect(result.sideB.lockReason).toBe('missing');
    // reason should mention issue date
    expect(result.sideA.reason.toLowerCase()).toMatch(/issue/);
    expect(result.sideB.reason.toLowerCase()).toMatch(/issue/);
  });

  it('each side uses its own sourceUrl: sideA present, sideB null → sideA clears, sideB locked missing', () => {
    const disc: DiscInput = {
      issueYear: highConf(1925),
      catalogNumber: 'OKeh-40321',
      isUSIssue: highConf(true),
      sideA: {
        sourceUrl: highConf('https://example.com/a'),
        song: {
          rightsYear: highConf(1900),
          isTraditional: highConf(false),
          versionRegistration: highConf(null),
        },
      },
      sideB: {
        sourceUrl: null, // missing
        song: {
          rightsYear: highConf(1900),
          isTraditional: highConf(false),
          versionRegistration: highConf(null),
        },
      },
    };
    const result = evaluateDisc(disc, evalDate);
    expect(result.sideA.status).toBe('cleared');
    expect(result.sideB.status).toBe('locked');
    expect(result.sideB.lockReason).toBe('missing');
  });

  it('each side uses its own sourceUrl: sideA null, sideB present → sideA locked missing, sideB clears', () => {
    const disc: DiscInput = {
      issueYear: highConf(1925),
      catalogNumber: 'OKeh-40321',
      isUSIssue: highConf(true),
      sideA: {
        sourceUrl: null, // missing
        song: {
          rightsYear: highConf(1900),
          isTraditional: highConf(false),
          versionRegistration: highConf(null),
        },
      },
      sideB: {
        sourceUrl: highConf('https://example.com/b'),
        song: {
          rightsYear: highConf(1900),
          isTraditional: highConf(false),
          versionRegistration: highConf(null),
        },
      },
    };
    const result = evaluateDisc(disc, evalDate);
    expect(result.sideA.status).toBe('locked');
    expect(result.sideA.lockReason).toBe('missing');
    expect(result.sideB.status).toBe('cleared');
  });
});

// ─── internal error ──────────────────────────────────────────────────────────

describe('internal error', () => {
  it('reason starts with "internal error:" when an unexpected error occurs', () => {
    // Force an error by passing a totally invalid input that bypasses TypeScript
    const badInput = null as unknown as GateInput;
    const result = evaluate(badInput, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('missing');
    expect(result.reason.startsWith('internal error:')).toBe(true);
  });
});

// ─── uncertain checks ─────────────────────────────────────────────────────────

describe('uncertain', () => {
  it('versionRegistration at medium confidence → locked, uncertain', () => {
    const input: GateInput = {
      recording: {
        issueYear: highConf(1920),
        catalogNumber: 'OKeh-20000',
        sourceUrl: highConf('https://example.com'),
        isUSIssue: highConf(true),
      },
      song: {
        rightsYear: highConf(1900),
        isTraditional: highConf(false),
        versionRegistration: { value: null, confidence: 'medium' },
      },
    };
    const result = evaluate(input, evalDate);
    expect(result.status).toBe('locked');
    expect(result.lockReason).toBe('uncertain');
  });
});

// ─── traditional tune clears (the fix 2 test) ────────────────────────────────

describe('traditional tune clearing', () => {
  it('traditional tune at high confidence with null rightsYear and null registration, issued 1925, clears on 2026-11-14', () => {
    const input: GateInput = {
      recording: {
        issueYear: highConf(1925),
        catalogNumber: 'OKeh-40321',
        sourceUrl: highConf('https://example.com'),
        isUSIssue: highConf(true),
      },
      song: {
        rightsYear: null,
        isTraditional: highConf(true),
        versionRegistration: highConf(null),
      },
    };
    const result = evaluate(input, { year: 2026, month: 11, day: 14 });
    expect(result.status).toBe('cleared');
  });
});
