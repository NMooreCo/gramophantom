// Feature: rights-gate | Property P14 (R1.6)
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluateDisc } from '../../src/rights/gate.js';
import type { CalendarDate, DiscInput } from '../../src/rights/types.js';
import { arbDate, arbDisc } from './generators.js';

describe('P14 — Disc sides share recording verdict', () => {
  it('for any arbDisc × arbDate: sideA.recordingRule equals sideB.recordingRule', () => {
    fc.assert(
      fc.property(arbDisc, arbDate, (disc: DiscInput, date: CalendarDate) => {
        const result = evaluateDisc(disc, date);
        // Both sides must have the same recordingRule (same rule label and same freeOn)
        expect(result.sideA.recordingRule).toEqual(result.sideB.recordingRule);
      }),
      { numRuns: 200 },
    );
  });
});
