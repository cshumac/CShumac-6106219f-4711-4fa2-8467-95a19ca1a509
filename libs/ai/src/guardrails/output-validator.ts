import type { ZodType } from 'zod';

/**
 * Stable error code returned to callers and surfaced as the `error` field
 * in a 502 response body. Stable so the dashboard / e2e tests can match
 * on it without reading the underlying Zod issue tree.
 */
export const LLM_INVALID_RESPONSE_CODE = 'llm_invalid_response';

export class OutputValidationError extends Error {
  readonly code = LLM_INVALID_RESPONSE_CODE;
  readonly schemaName: string;
  readonly cause: unknown;

  constructor(opts: { schemaName: string; message: string; cause: unknown }) {
    super(opts.message);
    this.name = 'OutputValidationError';
    this.schemaName = opts.schemaName;
    this.cause = opts.cause;
  }
}

export interface ValidateOptions<T> {
  schema: ZodType<T>;
  schemaName: string;
  raw: unknown;
}

/**
 * Validate a raw LLM response against a Zod schema. If `raw` is a string
 * it is JSON-parsed first, so a model returning a JSON-encoded string
 * (the common shape from `response_format: json_schema`) still works.
 *
 * Throws `OutputValidationError` (code `llm_invalid_response`) on:
 *   - non-JSON string input
 *   - schema mismatch (missing fields, enum out-of-range, wrong type)
 *
 * The `OpenAiLlmClient.generateStructured` path also calls `schema.parse`
 * directly — this helper exists so the same validation contract is
 * reusable by services that already hold parsed data, and so callers can
 * `instanceof OutputValidationError` instead of regex-matching messages.
 */
export function validateOutput<T>(opts: ValidateOptions<T>): T {
  let candidate: unknown = opts.raw;
  if (typeof candidate === 'string') {
    try {
      candidate = JSON.parse(candidate);
    } catch (err) {
      throw new OutputValidationError({
        schemaName: opts.schemaName,
        message: `OutputValidator: model returned non-JSON content for schema "${opts.schemaName}".`,
        cause: err,
      });
    }
  }
  const parsed = opts.schema.safeParse(candidate);
  if (!parsed.success) {
    throw new OutputValidationError({
      schemaName: opts.schemaName,
      message: `OutputValidator: model output failed schema "${opts.schemaName}".`,
      cause: parsed.error,
    });
  }
  return parsed.data as T;
}
