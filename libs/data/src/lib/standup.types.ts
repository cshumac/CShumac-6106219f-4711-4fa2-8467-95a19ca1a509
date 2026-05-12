/**
 * The three required markdown sections produced by `GET /reports/standup`
 * (issue 13). Server-side bucketing happens in `apps/api`'s ReportsService
 * before the LLM call so the model only assembles prose from a fixed
 * scaffold — never decides itself which bucket a task belongs in.
 */
export const STANDUP_BUCKETS = [
  'completed',
  'started_or_updated',
  'blocked_or_stale',
] as const;

export type StandupBucket = (typeof STANDUP_BUCKETS)[number];

export function isStandupBucket(value: unknown): value is StandupBucket {
  return (
    typeof value === 'string' &&
    (STANDUP_BUCKETS as readonly string[]).includes(value)
  );
}

/**
 * Public response shape of `GET /reports/standup`. The dashboard's
 * insights card binds against this directly; the markdown body is
 * rendered through the existing markdown surface used elsewhere in the
 * dashboard. `generatedAt` is the server-side wall clock at the moment
 * the request landed, so a time-zone shift on the client doesn't cause
 * "the standup is stale" confusion.
 */
export interface StandupReport {
  markdown: string;
  generatedAt: string;
}
