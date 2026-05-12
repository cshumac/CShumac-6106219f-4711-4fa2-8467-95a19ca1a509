import {
  CATEGORIZATION_PRIORITIES,
  type CategorizationSuggestion,
  ESTIMATED_EFFORT_LABELS,
  MAX_CATEGORIZATION_CATEGORY_LENGTH,
  MAX_CATEGORIZATION_TAG_LENGTH,
  MAX_CATEGORIZATION_TAGS,
} from '@turbo-vets-init/data';
import { z } from 'zod';
import type { LlmClient } from '../llm/llm-client';
import {
  CATEGORIZATION_PROMPT_VERSION,
  CATEGORIZATION_SCHEMA_NAME,
  CATEGORIZATION_SYSTEM_PROMPT,
  buildCategorizationUserMessage,
  type CategorizationInput,
} from '../prompts/categorization.prompt';

/**
 * Zod schema mirroring the `CategorizationSuggestion` contract in
 * `libs/data`. Single source of validation: the LLM client's
 * `generateStructured` parses against this schema, so a malformed
 * response (issue 10 adversarial scenario 6) bubbles up as a `ZodError`
 * to the controller which translates to 502 `{error:'llm_invalid_response'}`.
 *
 * The bounded enums + array/string caps mirror the
 * `MAX_CATEGORIZATION_*` constants in `libs/data` so the contract stays
 * single-sourced. A future product change to the priority/effort space
 * is a one-line change in `libs/data` that this schema picks up via the
 * exported tuple.
 */
export const CategorizationOutputSchema = z.object({
  category: z
    .string()
    .min(1)
    .max(MAX_CATEGORIZATION_CATEGORY_LENGTH),
  priority: z.enum([...CATEGORIZATION_PRIORITIES] as ['Low', 'Medium', 'High']),
  tags: z
    .array(z.string().min(1).max(MAX_CATEGORIZATION_TAG_LENGTH))
    .min(1)
    .max(MAX_CATEGORIZATION_TAGS),
  estimatedEffort: z.enum(
    [...ESTIMATED_EFFORT_LABELS] as ['XS', 'S', 'M', 'L', 'XL'],
  ),
});

export type CategorizationOutput = z.infer<typeof CategorizationOutputSchema>;

/**
 * Plain class (not `@Injectable`) — `libs/ai` stays Nest-agnostic per
 * `docs/MODULE_BOUNDARIES.md`. apps/api wires this via a factory provider
 * in `CategorizeModule` and injects the `LLM_CLIENT` token.
 *
 * Calls `llm.generateStructured` with the versioned system prompt + the
 * JSON-stringified user payload. The LLM client's structured-output path
 * already validates against the Zod schema, so a malformed response
 * surfaces as `ZodError` — the controller catches that and returns 502.
 */
export class CategorizationService {
  readonly promptVersion = CATEGORIZATION_PROMPT_VERSION;
  readonly schemaName = CATEGORIZATION_SCHEMA_NAME;

  constructor(private readonly llm: LlmClient) {}

  /**
   * Generate a categorization suggestion for a candidate task.
   *
   * Throws `ZodError` if the LLM returns a malformed structured payload
   * (issue 10 adversarial scenario 6). Callers should treat that as a
   * 502, not 500 — the request is well-formed, the model misbehaved.
   */
  async suggest(
    input: CategorizationInput,
  ): Promise<CategorizationSuggestion> {
    const result = await this.llm.generateStructured<CategorizationOutput>({
      system: CATEGORIZATION_SYSTEM_PROMPT,
      user: buildCategorizationUserMessage(input),
      schema: CategorizationOutputSchema,
      schemaName: this.schemaName,
    });
    // The schema infers to a strict superset of CategorizationSuggestion
    // (same fields, same enums) — the cast is a structural identity, not
    // a widening. A future divergence between the two would surface here
    // as a TS error.
    return {
      category: result.category,
      priority: result.priority,
      tags: result.tags,
      estimatedEffort: result.estimatedEffort,
    };
  }
}
