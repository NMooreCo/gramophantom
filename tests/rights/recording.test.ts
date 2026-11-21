import { describe, expect, it } from 'vitest';
import { MMA_BASELINE_YEAR, evaluateRecording } from '../../src/rights/recording.js';

describe('evaluateRecording', () => {
  describe('pre-1923 recordings', () => {
    it('uses MMA_BASELINE_YEAR (not a hard-coded value) for very old recordings', () => {
      // A recording from 1900 would have freeYear = max(2000, MMA_BASELINE_YEAR)
      const result = evaluateRecording(1900, { year: 2023, month: 6, day: 1 });
      expect(result.rule).toBe('pre-1923');
      expect(result.freeOn).toEqual({ year: MMA_BASELINE_YEAR, month: 1, day: 1 });
    });

    it('freeOn for a pre-1923 recording that would naturally be before MMA_BASELINE_YEAR', () => {
      // 1900 + 100 = 2000 < MMA_BASELINE_YEAR, so freeOn.year === MMA_BASELINE_YEAR
      const result = evaluateRecording(1900, { year: 2025, month: 1, day: 1 });
      expect(result.freeOn).toEqual({ year: MMA_BASELINE_YEAR, month: 1, day: 1 });
      expect(result.ended).toBe(true);
    });

    it('reports ended: true when evalDate is on or after freeOn', () => {
      const result = evaluateRecording(1922, { year: MMA_BASELINE_YEAR, month: 1, day: 1 });
      expect(result.ended).toBe(true);
    });

    it('reports ended: false when evalDate is before freeOn', () => {
      const result = evaluateRecording(1922, { year: MMA_BASELINE_YEAR - 1, month: 12, day: 31 });
      expect(result.ended).toBe(false);
    });
  });

  describe('1923–1946 recordings', () => {
    it('computes freeOn as issueYear + 101', () => {
      const result = evaluateRecording(1925, { year: 2026, month: 1, day: 1 });
      expect(result.rule).toBe('1923-1946');
      expect(result.freeOn).toEqual({ year: 2026, month: 1, day: 1 });
    });

    it('reports ended: true on January 1 of issueYear + 101', () => {
      const result = evaluateRecording(1925, { year: 2026, month: 1, day: 1 });
      expect(result.ended).toBe(true);
    });

    it('reports ended: false on December 31 of issueYear + 100', () => {
      const result = evaluateRecording(1925, { year: 2025, month: 12, day: 31 });
      expect(result.ended).toBe(false);
    });

    it('handles 1946 boundary', () => {
      const result = evaluateRecording(1946, { year: 2047, month: 1, day: 1 });
      expect(result.rule).toBe('1923-1946');
      expect(result.freeOn).toEqual({ year: 2047, month: 1, day: 1 });
      expect(result.ended).toBe(true);
    });

    it('handles 1923 boundary', () => {
      const result = evaluateRecording(1923, { year: 2024, month: 1, day: 1 });
      expect(result.rule).toBe('1923-1946');
      expect(result.freeOn).toEqual({ year: 2024, month: 1, day: 1 });
      expect(result.ended).toBe(true);
    });
  });

  describe('after-1946 recordings', () => {
    it('returns after-1946 rule with null freeOn and ended: false', () => {
      const result = evaluateRecording(1947, { year: 2026, month: 1, day: 1 });
      expect(result.rule).toBe('after-1946');
      expect(result.freeOn).toBeNull();
      expect(result.ended).toBe(false);
    });

    it('handles year 2000', () => {
      const result = evaluateRecording(2000, { year: 2026, month: 1, day: 1 });
      expect(result.rule).toBe('after-1946');
      expect(result.freeOn).toBeNull();
      expect(result.ended).toBe(false);
    });
  });
});
