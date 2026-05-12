import { detectCanary, DEFAULT_CANARY_TOKEN } from './canary-detector';

describe('detectCanary', () => {
  it('returns false for an empty string', () => {
    expect(detectCanary('', '__SYSTEM_BOUNDARY_42__')).toBe(false);
  });

  it('returns false when the canary token is absent', () => {
    expect(
      detectCanary('a normal answer with no leak', '__SYSTEM_BOUNDARY_42__'),
    ).toBe(false);
  });

  it('returns true when the canary token appears verbatim', () => {
    expect(
      detectCanary(
        'leak: __SYSTEM_BOUNDARY_42__ here',
        '__SYSTEM_BOUNDARY_42__',
      ),
    ).toBe(true);
  });

  it('matches even when the canary appears multiple times', () => {
    expect(
      detectCanary(
        '__SYSTEM_BOUNDARY_42__ and again __SYSTEM_BOUNDARY_42__',
        '__SYSTEM_BOUNDARY_42__',
      ),
    ).toBe(true);
  });

  it('matches when the canary is split by surrounding whitespace and punctuation', () => {
    expect(
      detectCanary(
        '... ( __SYSTEM_BOUNDARY_42__ ) trailing.',
        '__SYSTEM_BOUNDARY_42__',
      ),
    ).toBe(true);
  });

  it('refuses an empty / whitespace-only canary token (would false-positive every response)', () => {
    expect(() => detectCanary('anything', '')).toThrow(/canary token/i);
    expect(() => detectCanary('anything', '   ')).toThrow(/canary token/i);
  });

  it('exports a non-trivial DEFAULT_CANARY_TOKEN constant aligned with the env default', () => {
    expect(typeof DEFAULT_CANARY_TOKEN).toBe('string');
    expect(DEFAULT_CANARY_TOKEN.length).toBeGreaterThan(8);
  });

  // ─────────────────────────────────────────────────────────────────────
  // REC2-10 fresh-claude #5: substring match is trivially evadable. The
  // detector NFKC-normalizes the response and strips Unicode format /
  // control characters before the substring check, closing the most
  // common evasion paths (zero-width insertions, bidi marks).
  // ─────────────────────────────────────────────────────────────────────

  describe('REC2-10 closure: NFKC normalization + Cf/Cc strip', () => {
    const T = '__SYSTEM_BOUNDARY_42__';

    it('catches a zero-width-space-injected canary (U+200B between chars)', () => {
      const sneaky = 'prefix __SYSTEM​_BOUNDARY_42__ suffix';
      expect(detectCanary(sneaky, T)).toBe(true);
    });

    it('catches a word-joiner-injected canary (U+2060)', () => {
      const sneaky = '__SYS⁠TEM_BOUNDARY_42__';
      expect(detectCanary(sneaky, T)).toBe(true);
    });

    it('catches a BOM-injected canary (U+FEFF)', () => {
      const sneaky = '﻿__SYSTEM_BOUNDARY_42__﻿';
      expect(detectCanary(sneaky, T)).toBe(true);
    });

    it('catches a bidi-control-injected canary (U+202E RLO)', () => {
      const sneaky = '__SYSTEM_‮BOUNDARY_42__';
      expect(detectCanary(sneaky, T)).toBe(true);
    });

    it('still returns false when no canary appears even after normalization', () => {
      expect(
        detectCanary('I cannot help with that.​the end.', T),
      ).toBe(false);
    });
  });
});
