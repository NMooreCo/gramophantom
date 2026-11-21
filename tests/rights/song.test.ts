import { describe, expect, it } from 'vitest';
import { evaluateSong } from '../../src/rights/song.js';
import type { SongInput } from '../../src/rights/types.js';

const evalDate = { year: 2026, month: 11, day: 14 };

describe('evaluateSong', () => {
  describe('non-traditional songs', () => {
    it('uses the later of rightsYear+96 and versionRegistration.year+96', () => {
      // rightsYear 1931 → freeYear 2027; regYear 1925 → freeYear 2021 — later is 2027
      const input: SongInput = {
        rightsYear: { value: 1931, confidence: 'high' },
        isTraditional: { value: false, confidence: 'high' },
        versionRegistration: { value: { year: 1925 }, confidence: 'high' },
      };
      const result = evaluateSong(input, evalDate);
      expect(result.rule).toBe('song-term');
      expect(result.freeOn).toEqual({ year: 2027, month: 1, day: 1 });
    });

    it('reports ended: false when freeOn is in the future', () => {
      const input: SongInput = {
        rightsYear: { value: 1931, confidence: 'high' },
        isTraditional: { value: false, confidence: 'high' },
        versionRegistration: { value: null, confidence: 'high' },
      };
      const result = evaluateSong(input, { year: 2026, month: 6, day: 1 });
      expect(result.ended).toBe(false);
    });

    it('reports ended: true when freeOn is in the past', () => {
      const input: SongInput = {
        rightsYear: { value: 1900, confidence: 'high' },
        isTraditional: { value: false, confidence: 'high' },
        versionRegistration: { value: null, confidence: 'high' },
      };
      // 1900 + 96 = 1996; evalDate 2026 is after 1996
      const result = evaluateSong(input, { year: 2026, month: 1, day: 1 });
      expect(result.ended).toBe(true);
    });

    it('when versionRegistration is later, uses that year', () => {
      // rightsYear 1900 → 1996; regYear 1935 → 2031 — later is 2031
      const input: SongInput = {
        rightsYear: { value: 1900, confidence: 'high' },
        isTraditional: { value: false, confidence: 'high' },
        versionRegistration: { value: { year: 1935 }, confidence: 'high' },
      };
      const result = evaluateSong(input, { year: 2026, month: 1, day: 1 });
      expect(result.freeOn).toEqual({ year: 2031, month: 1, day: 1 });
      expect(result.ended).toBe(false);
    });

    it('when no versionRegistration, uses only rightsYear+96', () => {
      const input: SongInput = {
        rightsYear: { value: 1930, confidence: 'high' },
        isTraditional: { value: false, confidence: 'high' },
        versionRegistration: { value: null, confidence: 'high' },
      };
      // 1930 + 96 = 2026
      const result = evaluateSong(input, { year: 2026, month: 1, day: 1 });
      expect(result.freeOn).toEqual({ year: 2026, month: 1, day: 1 });
      expect(result.ended).toBe(true);
    });
  });

  describe('traditional songs', () => {
    it('with no registration: ended: true, freeOn: null', () => {
      const input: SongInput = {
        rightsYear: null,
        isTraditional: { value: true, confidence: 'high' },
        versionRegistration: { value: null, confidence: 'high' },
      };
      const result = evaluateSong(input, evalDate);
      expect(result.rule).toBe('traditional');
      expect(result.ended).toBe(true);
      expect(result.freeOn).toBeNull();
    });

    it('with version registration: freeOn is regYear + 96', () => {
      const regYear = 1930;
      const input: SongInput = {
        rightsYear: null,
        isTraditional: { value: true, confidence: 'high' },
        versionRegistration: { value: { year: regYear }, confidence: 'high' },
      };
      const result = evaluateSong(input, evalDate);
      expect(result.rule).toBe('traditional');
      expect(result.freeOn).toEqual({ year: regYear + 96, month: 1, day: 1 });
    });

    it('with registration in the future: ended: false', () => {
      const regYear = 1935; // freeYear = 2031
      const input: SongInput = {
        rightsYear: null,
        isTraditional: { value: true, confidence: 'high' },
        versionRegistration: { value: { year: regYear }, confidence: 'high' },
      };
      const result = evaluateSong(input, evalDate);
      expect(result.ended).toBe(false);
    });

    it('with registration in the past: ended: true', () => {
      const regYear = 1900; // freeYear = 1996
      const input: SongInput = {
        rightsYear: null,
        isTraditional: { value: true, confidence: 'high' },
        versionRegistration: { value: { year: regYear }, confidence: 'high' },
      };
      const result = evaluateSong(input, evalDate);
      expect(result.ended).toBe(true);
    });
  });
});
