import { validate } from 'class-validator';
import 'reflect-metadata';
import {
  CATEGORIZATION_PRIORITIES,
  CategorizeRequest,
  ESTIMATED_EFFORT_LABELS,
  MAX_CATEGORIZE_DESCRIPTION_LENGTH,
  MAX_CATEGORIZE_TITLE_LENGTH,
  MAX_CATEGORIZATION_CATEGORY_LENGTH,
  MAX_CATEGORIZATION_TAG_LENGTH,
  MAX_CATEGORIZATION_TAGS,
  isCategorizationPriority,
  isEstimatedEffortLabel,
} from './categorize.types';

describe('categorize.types (issue 11 contract)', () => {
  it('exposes the Low/Medium/High priority space the AC mandates', () => {
    expect(CATEGORIZATION_PRIORITIES).toEqual(['Low', 'Medium', 'High']);
    for (const p of CATEGORIZATION_PRIORITIES) {
      expect(isCategorizationPriority(p)).toBe(true);
    }
    expect(isCategorizationPriority('low')).toBe(false);
    expect(isCategorizationPriority('Critical')).toBe(false);
  });

  it('exposes the XS/S/M/L/XL effort space the AC mandates', () => {
    expect(ESTIMATED_EFFORT_LABELS).toEqual(['XS', 'S', 'M', 'L', 'XL']);
    for (const e of ESTIMATED_EFFORT_LABELS) {
      expect(isEstimatedEffortLabel(e)).toBe(true);
    }
    expect(isEstimatedEffortLabel('s')).toBe(false);
    expect(isEstimatedEffortLabel('XXL')).toBe(false);
  });

  it('exports stable cap constants for downstream services to reuse', () => {
    expect(MAX_CATEGORIZE_TITLE_LENGTH).toBeGreaterThan(0);
    expect(MAX_CATEGORIZE_DESCRIPTION_LENGTH).toBeGreaterThan(
      MAX_CATEGORIZE_TITLE_LENGTH,
    );
    expect(MAX_CATEGORIZATION_TAGS).toBeGreaterThan(0);
    expect(MAX_CATEGORIZATION_TAG_LENGTH).toBeGreaterThan(0);
    expect(MAX_CATEGORIZATION_CATEGORY_LENGTH).toBeGreaterThan(0);
  });

  describe('CategorizeRequest DTO', () => {
    function build(overrides: Partial<{ title: unknown; description: unknown }>): CategorizeRequest {
      const dto = new CategorizeRequest();
      Object.assign(dto, overrides);
      return dto;
    }

    it('accepts {title} alone (description optional)', async () => {
      const errors = await validate(build({ title: 'Fix SSL cert' }));
      expect(errors).toHaveLength(0);
    });

    it('accepts {title, description} when both fit the caps', async () => {
      const errors = await validate(
        build({
          title: 'Fix SSL cert',
          description: "The renewed cert isn't picking up on staging",
        }),
      );
      expect(errors).toHaveLength(0);
    });

    it('rejects empty title (MinLength 1)', async () => {
      const errors = await validate(build({ title: '' }));
      expect(errors).not.toHaveLength(0);
      expect(errors[0].property).toBe('title');
    });

    it('rejects missing title (IsString fires)', async () => {
      const errors = await validate(build({}));
      expect(errors).not.toHaveLength(0);
      expect(errors[0].property).toBe('title');
    });

    it('rejects oversized title (> MAX_CATEGORIZE_TITLE_LENGTH)', async () => {
      const tooLong = 'x'.repeat(MAX_CATEGORIZE_TITLE_LENGTH + 1);
      const errors = await validate(build({ title: tooLong }));
      expect(errors).not.toHaveLength(0);
      expect(errors[0].property).toBe('title');
    });

    it('rejects oversized description (> MAX_CATEGORIZE_DESCRIPTION_LENGTH)', async () => {
      const tooLong = 'x'.repeat(MAX_CATEGORIZE_DESCRIPTION_LENGTH + 1);
      const errors = await validate(
        build({ title: 'ok', description: tooLong }),
      );
      expect(errors).not.toHaveLength(0);
      expect(errors[0].property).toBe('description');
    });

    it('rejects non-string title', async () => {
      const errors = await validate(build({ title: 42 }));
      expect(errors).not.toHaveLength(0);
      expect(errors[0].property).toBe('title');
    });
  });
});
