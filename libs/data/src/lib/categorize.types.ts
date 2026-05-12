import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * User-facing priority labels used by `POST /categorize`. Capitalized to
 * match the `priority: 'Low'|'Medium'|'High'` AC in
 * `docs/issues/11-smart-categorization-auto-tagging.md`. The dashboard
 * lower-cases the chosen value before submitting it on `POST /tasks`,
 * where the existing `TaskPriority` enum (`'low'|'medium'|'high'`) lives.
 */
export type CategorizationPriority = 'Low' | 'Medium' | 'High';

export const CATEGORIZATION_PRIORITIES: readonly CategorizationPriority[] = [
  'Low',
  'Medium',
  'High',
] as const;

/**
 * T-shirt sizing labels used by `POST /categorize`. The dashboard maps
 * these to the numeric `Task.estimatedEffort` (XS=1 / S=2 / M=3 / L=5 /
 * XL=8) before submitting via the create form. Stored on the suggestion
 * row only — Task.estimatedEffort stays numeric.
 */
export type EstimatedEffortLabel = 'XS' | 'S' | 'M' | 'L' | 'XL';

export const ESTIMATED_EFFORT_LABELS: readonly EstimatedEffortLabel[] = [
  'XS',
  'S',
  'M',
  'L',
  'XL',
] as const;

export function isCategorizationPriority(
  value: unknown,
): value is CategorizationPriority {
  return (
    typeof value === 'string' &&
    (CATEGORIZATION_PRIORITIES as readonly string[]).includes(value)
  );
}

export function isEstimatedEffortLabel(
  value: unknown,
): value is EstimatedEffortLabel {
  return (
    typeof value === 'string' &&
    (ESTIMATED_EFFORT_LABELS as readonly string[]).includes(value)
  );
}

export const MAX_CATEGORIZE_TITLE_LENGTH = 200;
export const MAX_CATEGORIZE_DESCRIPTION_LENGTH = 4000;
/** Cap on tag count returned to the dashboard so a runaway model can't blow up the chip group. */
export const MAX_CATEGORIZATION_TAGS = 6;
/** Cap on per-tag length so a single tag can't fill the chip with a paragraph. */
export const MAX_CATEGORIZATION_TAG_LENGTH = 32;
/** Cap on `category` string length — keeps the chip bounded and the JSON envelope small. */
export const MAX_CATEGORIZATION_CATEGORY_LENGTH = 64;

/**
 * Public response shape of `POST /categorize`. The keys + value spaces
 * are the contract the dashboard's create-task form binds against; the
 * Zod schema in libs/ai mirrors this shape so the LLM's structured
 * output is validated against the SAME contract before reaching the
 * controller.
 */
export interface CategorizationSuggestion {
  category: string;
  priority: CategorizationPriority;
  tags: string[];
  estimatedEffort: EstimatedEffortLabel;
}

/**
 * `POST /categorize` request body. `title` is required so the model has
 * something to anchor on; `description` is optional but bounded so a
 * malicious payload can't drive the LLM call cost or bypass issue 10's
 * 8KB sanitizer floor by starving it on the title field. The 4KB
 * description cap is well under the 8KB sanitizer cap and the 15KB
 * `MAX_TASK_DESCRIPTION_LENGTH` so the categorize boundary stays the
 * tightest.
 */
export class CategorizeRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_CATEGORIZE_TITLE_LENGTH)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_CATEGORIZE_DESCRIPTION_LENGTH)
  description?: string;
}
