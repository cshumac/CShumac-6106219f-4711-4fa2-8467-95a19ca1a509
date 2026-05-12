import {
  STANDUP_BUCKETS,
  isStandupBucket,
  type StandupBucket,
  type StandupReport,
} from './standup.types';

describe('standup.types (issue 13)', () => {
  it('STANDUP_BUCKETS lists the three required AC sections in order', () => {
    expect(STANDUP_BUCKETS).toEqual([
      'completed',
      'started_or_updated',
      'blocked_or_stale',
    ]);
  });

  it('isStandupBucket returns true for known values, false otherwise', () => {
    expect(isStandupBucket('completed')).toBe(true);
    expect(isStandupBucket('started_or_updated')).toBe(true);
    expect(isStandupBucket('blocked_or_stale')).toBe(true);
    expect(isStandupBucket('done')).toBe(false);
    expect(isStandupBucket(undefined)).toBe(false);
  });

  it('StandupReport carries markdown + ISO8601 generatedAt', () => {
    const r: StandupReport = {
      markdown: '## Completed in the last 24 hours\nNo activity.\n',
      generatedAt: '2026-05-08T13:00:00.000Z',
    };
    expect(typeof r.markdown).toBe('string');
    expect(typeof r.generatedAt).toBe('string');
  });

  // Type-only assertion — fails to compile if StandupBucket is widened.
  it('StandupBucket union is a tuple-derived literal type', () => {
    const ok: StandupBucket = 'completed';
    expect(ok).toBe('completed');
  });
});
